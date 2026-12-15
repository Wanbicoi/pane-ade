import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createHostServer,
  createRemoteHost,
  HOST_CONNECTION_LOST,
  type Host,
  type HostEvent,
  type HostLink,
  type HostProcessExit,
  type HostSpawnOptions,
  hostCallSchema,
  hostEventSchema,
  hostReplySchema,
} from "@pane-ade/core";
import { createLocalHost } from "@pane-ade/core/local-host";

const local = createLocalHost();

interface Recorded {
  options: Pick<HostSpawnOptions, "onData" | "onStderr" | "onExit">;
  out(): string;
  err(): string;
  exit: Promise<HostProcessExit>;
  /** Output as it stood at the moment of exit, to prove nothing arrives after it. */
  outAtExit(): string | null;
}

function record(): Recorded {
  const decoder = new TextDecoder();
  let out = "";
  let err = "";
  let outAtExit: string | null = null;
  let finish: (exit: HostProcessExit) => void = () => undefined;
  const exit = new Promise<HostProcessExit>((resolve) => {
    finish = resolve;
  });
  return {
    options: {
      onData: (bytes) => {
        out += decoder.decode(bytes, { stream: true });
      },
      onStderr: (bytes) => {
        err += decoder.decode(bytes, { stream: true });
      },
      onExit: (result) => {
        outAtExit = out;
        finish(result);
      },
    },
    out: () => out,
    err: () => err,
    exit,
    outAtExit: () => outAtExit,
  };
}

async function until(condition: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await Bun.sleep(10);
  }
}

function overTheWire(served: Host): {
  host: Promise<Host>;
  dispose(): void;
  /** The link says it is gone, as a dropped connection would. */
  drop(reason: Error): void;
} {
  const handlers = new Set<(event: HostEvent) => void>();
  const closeHandlers = new Set<(reason: Error) => void>();
  let dropped: Error | null = null;
  const server = createHostServer(served, (event) => {
    const received = hostEventSchema.parse(JSON.parse(JSON.stringify(event)));
    for (const handler of handlers) handler(received);
  });
  const link: HostLink = {
    call: async (call) => {
      const received = hostCallSchema.parse(JSON.parse(JSON.stringify(call)));
      return hostReplySchema.parse(JSON.parse(JSON.stringify(await server.call(received))));
    },
    onEvent: (handler) => {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    onClose: (handler) => {
      if (dropped) handler(dropped);
      else closeHandlers.add(handler);
      return () => closeHandlers.delete(handler);
    },
  };
  return {
    host: createRemoteHost("far", link),
    dispose: () => server.dispose(),
    drop: (reason) => {
      dropped = reason;
      for (const handler of [...closeHandlers]) handler(reason);
    },
  };
}

const disposers: Array<() => void> = [];
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
});

function suite(name: string, makeHost: () => Promise<Host>): void {
  describe.skipIf(process.platform === "win32")(`a process on ${name}`, () => {
    test("a piped process gets input, closes it, and reports its output and exit", async () => {
      const host = await makeHost();
      const seen = record();
      const process = await host.exec.spawn({ command: "cat", args: [], ...seen.options });
      process.write("hello\n");
      process.close();
      expect(await seen.exit).toEqual({ code: 0, signal: null });
      expect(seen.out()).toBe("hello\n");
      expect(process.pid).toEqual(expect.any(Number));
    });

    test("standard error is its own stream, and all output arrives before the exit", async () => {
      const host = await makeHost();
      const seen = record();
      await host.exec.spawn({
        command: "sh",
        args: ["-c", "printf out; printf err >&2"],
        ...seen.options,
      });
      await seen.exit;
      expect(seen.out()).toBe("out");
      expect(seen.err()).toBe("err");
      expect(seen.outAtExit()).toBe("out");
    });

    test("reports the exit code", async () => {
      const host = await makeHost();
      const seen = record();
      await host.exec.spawn({ command: "sh", args: ["-c", "exit 3"], ...seen.options });
      expect(await seen.exit).toEqual({ code: 3, signal: null });
    });

    test("runs in the given directory with the caller's environment added", async () => {
      const host = await makeHost();
      const seen = record();
      await host.exec.spawn({
        command: "sh",
        args: ["-c", 'pwd; printf "%s" "$PANE_ADE_SPAWN_TEST"'],
        cwd: "/tmp",
        env: { PANE_ADE_SPAWN_TEST: "added" },
        ...seen.options,
      });
      await seen.exit;
      expect(seen.out()).toBe("/tmp\nadded");
    });

    test("kill stops the process and its exit is still reported", async () => {
      const host = await makeHost();
      const seen = record();
      const process = await host.exec.spawn({ command: "sleep", args: ["30"], ...seen.options });
      process.kill();
      const exit = await seen.exit;
      expect(exit.code === null || exit.code > 0).toBe(true);
    });

    test("a missing program fails to start with ENOENT", async () => {
      const host = await makeHost();
      const error = await host.exec
        .spawn({ command: "pane-ade-no-such-program", args: [] })
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(Error);
      expect(error && typeof error === "object" && "code" in error ? error.code : null).toBe(
        "ENOENT",
      );
    });

    test("a terminal echoes typed input and has the size it was started with", async () => {
      const host = await makeHost();
      const seen = record();
      const process = await host.exec.spawn({
        command: "sh",
        args: ["-c", "stty size; cat"],
        pty: { cols: 100, rows: 30 },
        ...seen.options,
      });
      await until(() => seen.out().includes("30 100"), "the terminal size");
      process.write("typed\n");
      await until(() => seen.out().includes("typed"), "the echo");
      process.close();
      await seen.exit;
    });

    test("a terminal is told what it is, whatever TERM the host itself has", async () => {
      const host = await makeHost();
      const seen = record();
      // NOTE: A host reached over ssh without a terminal has TERM=dumb; a shell skips its prompt
      // setup for that, so the process must not inherit it.
      const process = await host.exec.spawn({
        command: "sh",
        args: ["-c", 'printf "term=%s;" "$TERM"; cat'],
        pty: { cols: 80, rows: 24 },
        env: {},
        ...seen.options,
      });
      await until(() => seen.out().includes("term="), "the TERM");
      process.close();
      await seen.exit;
      expect(seen.out()).toContain("term=xterm-256color;");
    });

    test("a terminal can be resized", async () => {
      const host = await makeHost();
      const seen = record();
      const process = await host.exec.spawn({
        command: "sh",
        args: ["-c", "read go; stty size"],
        pty: { cols: 80, rows: 24 },
        ...seen.options,
      });
      process.resize(120, 40);
      process.write("go\n");
      await until(() => seen.out().includes("40 120"), "the new size");
      await seen.exit;
    });
  });
}

/** A scratch directory, removed after the test. */
async function scratch(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "pane-ade-watch-"));
  disposers.push(() => void rm(dir, { recursive: true, force: true }));
  return dir;
}

function watchSuite(name: string, makeHost: () => Promise<Host>): void {
  describe(`a directory watch on ${name}`, () => {
    test("reports the entry that changed, and stops when closed", async () => {
      const host = await makeHost();
      const dir = await scratch();
      const names: Array<string | null> = [];
      const watch = await host.fs.watch(dir, { onChange: (entry) => names.push(entry) });
      await writeFile(join(dir, "one.txt"), "1");
      await until(() => names.includes("one.txt"), "the change");
      await watch.close();
      const heard = names.length;
      await writeFile(join(dir, "two.txt"), "2");
      await Bun.sleep(200);
      expect(names).toHaveLength(heard);
    });

    test("a directory that is not there is refused with its code", async () => {
      const host = await makeHost();
      const dir = await scratch();
      const error = await host.fs
        .watch(join(dir, "missing"), { onChange: () => undefined })
        .catch((caught: unknown) => caught);
      expect(error).toMatchObject({ code: "ENOENT" });
    });
  });
}

suite("the local host", async () => local);
suite("a host over the wire", async () => {
  const wired = overTheWire(local);
  disposers.push(wired.dispose);
  return wired.host;
});
watchSuite("the local host", async () => local);
watchSuite("a host over the wire", async () => {
  const wired = overTheWire(local);
  disposers.push(wired.dispose);
  return wired.host;
});

describe("a host connection", () => {
  test.skipIf(process.platform === "win32")(
    "closing it kills the processes it started, so a lost link leaves nothing running",
    async () => {
      const wired = overTheWire(local);
      const host = await wired.host;
      const seen = record();
      await host.exec.spawn({ command: "sleep", args: ["30"], ...seen.options });
      wired.dispose();
      const exit = await seen.exit;
      expect(exit.code === null || exit.code > 0).toBe(true);
    },
  );

  test.skipIf(process.platform === "win32")(
    "a lost link ends a running process once, as lost, whatever arrives after",
    async () => {
      const wired = overTheWire(local);
      disposers.push(wired.dispose);
      const host = await wired.host;
      const first = record();
      const second = record();
      await host.exec.spawn({ command: "sleep", args: ["30"], ...first.options });
      await host.exec.spawn({ command: "sleep", args: ["30"], ...second.options });
      const exits: HostProcessExit[] = [];
      const counting = { ...first.options, onExit: (exit: HostProcessExit) => exits.push(exit) };
      await host.exec.spawn({ command: "sleep", args: ["30"], ...counting });
      wired.drop(new Error("the connection to the host closed"));
      expect(await first.exit).toEqual({ code: null, signal: HOST_CONNECTION_LOST });
      expect(await second.exit).toEqual({ code: null, signal: HOST_CONNECTION_LOST });
      // NOTE: The host's own later word about the process is not a second ending.
      wired.dispose();
      await Bun.sleep(100);
      expect(exits).toEqual([{ code: null, signal: HOST_CONNECTION_LOST }]);
    },
  );

  test("a call on a lost link fails with the link's reason, and so does a new process", async () => {
    const wired = overTheWire(local);
    disposers.push(wired.dispose);
    const host = await wired.host;
    wired.drop(new Error("the connection to the host closed"));
    await expect(host.fs.stat("/")).rejects.toThrow("the connection to the host closed");
    await expect(host.exec.run("true", [])).rejects.toThrow("the connection to the host closed");
    await expect(host.exec.spawn({ command: "true", args: [] })).rejects.toThrow(
      "the connection to the host closed",
    );
  });

  test("closing the connection stops the watches it started", async () => {
    const wired = overTheWire(local);
    const host = await wired.host;
    const dir = await scratch();
    const names: Array<string | null> = [];
    await host.fs.watch(dir, { onChange: (entry) => names.push(entry) });
    wired.dispose();
    await writeFile(join(dir, "late.txt"), "x");
    await Bun.sleep(200);
    expect(names).toEqual([]);
  });

  test("a lost link ends every watch once, with the link's reason", async () => {
    const wired = overTheWire(local);
    disposers.push(wired.dispose);
    const host = await wired.host;
    const dir = await scratch();
    const reasons: string[] = [];
    await host.fs.watch(dir, {
      onChange: () => undefined,
      onEnd: (reason) => reasons.push(reason.message),
    });
    wired.drop(new Error("the connection to the host closed"));
    wired.dispose();
    await Bun.sleep(100);
    expect(reasons).toEqual(["the connection to the host closed"]);
    await expect(host.fs.watch(dir, { onChange: () => undefined })).rejects.toThrow(
      "the connection to the host closed",
    );
  });

  test("a watch the host ends by itself reaches the caller once, and is forgotten", async () => {
    const dir = await scratch();
    let end: ((reason: Error) => void) | undefined;
    const ending: Host = {
      ...local,
      fs: {
        ...local.fs,
        watch: async (_path, options) => {
          end = options.onEnd;
          return { close: () => undefined };
        },
      },
    };
    const events: HostEvent[] = [];
    const server = createHostServer(ending, (event) => events.push(event));
    expect(await server.call({ op: "watch", watchId: "w", path: dir })).toEqual({
      ok: true,
      value: null,
    });
    end?.(new Error("the directory went away"));
    expect(events).toEqual([
      { event: "watchEnded", watchId: "w", message: "the directory went away" },
    ]);
    // Asking to stop a watch that ended is not an error.
    expect(await server.call({ op: "unwatch", watchId: "w" })).toEqual({ ok: true, value: null });
  });

  test("a link that carries no events cannot start a watch", async () => {
    const link: HostLink = {
      call: async (call) => {
        const server = createHostServer(local, () => undefined);
        return server.call(call);
      },
    };
    const host = await createRemoteHost("quiet", link);
    await expect(host.fs.watch("/tmp", { onChange: () => undefined })).rejects.toThrow(
      "cannot carry a watch",
    );
  });

  test("a process that dies before its start call returns is not kept as running", async () => {
    const instant: Host = {
      ...local,
      exec: {
        ...local.exec,
        spawn: async (options) => {
          options.onExit?.({ code: 1, signal: null });
          return {
            pid: 1,
            write: () => undefined,
            resize: () => undefined,
            kill: () => undefined,
            close: () => undefined,
          };
        },
      },
    };
    const events: HostEvent[] = [];
    const server = createHostServer(instant, (event) => events.push(event));
    const reply = await server.call({ op: "spawn", processId: "p", command: "x", args: [] });
    expect(reply.ok).toBe(true);
    expect(events).toEqual([{ event: "exit", processId: "p", code: 1, signal: null }]);
    expect(await server.call({ op: "kill", processId: "p" })).toEqual({
      ok: false,
      message: "no running process p",
    });
  });

  test("a call about a process that does not exist fails instead of doing nothing", async () => {
    const server = createHostServer(local, () => undefined);
    for (const call of [
      { op: "write", processId: "ghost", base64: "" },
      { op: "kill", processId: "ghost" },
      { op: "close", processId: "ghost" },
      { op: "resize", processId: "ghost", cols: 80, rows: 24 },
    ] as const) {
      expect(await server.call(call)).toEqual({ ok: false, message: "no running process ghost" });
    }
  });

  test.skipIf(process.platform === "win32")(
    "a link that carries no events cannot start a process, but still reads files",
    async () => {
      const link: HostLink = {
        call: async (call) => {
          const server = createHostServer(local, () => undefined);
          return server.call(call);
        },
      };
      const host = await createRemoteHost("quiet", link);
      await expect(host.exec.spawn({ command: "true", args: [] })).rejects.toThrow(
        "cannot carry a running process",
      );
      expect((await host.exec.run("sh", ["-c", "printf ok"])).stdout).toBe("ok");
    },
  );
});
