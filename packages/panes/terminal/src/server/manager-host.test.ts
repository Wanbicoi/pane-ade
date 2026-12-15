import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Host, HostSpawnOptions } from "@pane-ade/sdk";
import { createLocalHost } from "../../../../kernel/host/src/index.ts";
import type { TerminalEvents } from "../shared/contract/index.ts";
import { TerminalManager } from "./manager.ts";
import { openTerminalStorage } from "./storage.ts";

const dirs: string[] = [];
const managers: TerminalManager[] = [];

afterEach(() => {
  for (const terminals of managers.splice(0)) terminals.closeAll();
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), "pane-ade-terminal-host-"));
  dirs.push(dir);
  return dir;
}

/** NOTE: A host that really runs things, but is not called `local`: the way another machine would be. */
const far: Host = { ...createLocalHost(), id: "far" };

async function manager(hostFor: (hostId: string) => Promise<Host>): Promise<TerminalManager> {
  const terminals = new TerminalManager(
    await openTerminalStorage(":memory:"),
    { shell: () => "/not/a/shell/on/the/host" },
    false,
    { now: Date.now, hostFor },
  );
  managers.push(terminals);
  return terminals;
}

async function until(condition: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await Bun.sleep(10);
  }
}

function collect(terminals: TerminalManager) {
  const out: string[] = [];
  const exits: TerminalEvents["exit"][] = [];
  terminals.onOutput((event) => out.push(event.data));
  terminals.onExit((event) => exits.push(event));
  return { text: () => out.join(""), exits };
}

describe("a terminal on another host", () => {
  test.skipIf(process.platform === "win32")(
    "runs the shell there: output arrives, input is typed, and a session is recorded",
    async () => {
      const terminals = await manager(async () => far);
      const seen = collect(terminals);
      const info = await terminals.start("p1", { cwd: workspace(), argv: ["cat"], host: "far" });
      expect(info).toMatchObject({ paneId: "p1", running: true, argv: ["cat"] });
      expect(info.pid).toBeGreaterThan(0);
      terminals.write("p1", "hello\n");
      await until(() => seen.text().includes("hello"), "the echo");
      expect(terminals.isRunning("p1")).toBe(true);
      expect(terminals.replay("p1")?.data).toContain("hello");
    },
  );

  test.skipIf(process.platform === "win32")(
    "starts with the size it was asked for and can be resized",
    async () => {
      const terminals = await manager(async () => far);
      const seen = collect(terminals);
      await terminals.start("p1", {
        cwd: workspace(),
        argv: ["sh", "-c", "stty size; read go; stty size"],
        cols: 100,
        rows: 30,
        host: "far",
      });
      await until(() => seen.text().includes("30 100"), "the first size");
      terminals.resize("p1", 120, 40);
      terminals.write("p1", "go\n");
      await until(() => seen.text().includes("40 120"), "the new size");
      expect(terminals.info("p1")).toMatchObject({ cols: 120, rows: 40 });
    },
  );

  test.skipIf(process.platform === "win32")(
    "reports the exit code and keeps the session listed",
    async () => {
      const terminals = await manager(async () => far);
      const seen = collect(terminals);
      await terminals.start("p1", { cwd: workspace(), argv: ["sh", "-c", "exit 7"], host: "far" });
      await until(() => seen.exits.length === 1, "the exit");
      expect(seen.exits[0]).toEqual({ paneId: "p1", exitCode: 7 });
      expect(terminals.info("p1")).toMatchObject({ running: false, exitCode: 7 });
      expect(terminals.isRunning("p1")).toBe(false);
    },
  );

  test.skipIf(process.platform === "win32")("kill stops it and the exit is reported", async () => {
    const terminals = await manager(async () => far);
    const seen = collect(terminals);
    await terminals.start("p1", { cwd: workspace(), argv: ["cat"], host: "far" });
    terminals.kill("p1");
    await until(() => seen.exits.length === 1, "the exit");
    expect(terminals.isRunning("p1")).toBe(false);
  });

  test.skipIf(process.platform === "win32")(
    "restarts there, and a bad directory leaves the running session alone",
    async () => {
      const terminals = await manager(async () => far);
      const dir = workspace();
      await terminals.start("p1", { cwd: dir, argv: ["cat"], host: "far" });
      const gone = join(dir, "gone");
      await expect(
        terminals.restart("p1", { cwd: gone, argv: ["cat"], host: "far" }),
      ).rejects.toThrow(`terminal cwd does not exist on host far: ${gone}`);
      expect(terminals.isRunning("p1")).toBe(true);
      const again = await terminals.restart("p1", { cwd: dir, argv: ["cat"], host: "far" });
      expect(again.running).toBe(true);
    },
  );
});

/** NOTE: A host whose `spawn` is the test's, so what is asked of it and what it answers are exact. */
function scripted(
  behave: (options: HostSpawnOptions) => void | Promise<void>,
  shell = "/bin/zsh",
): { host: Host; spawned: HostSpawnOptions[] } {
  const spawned: HostSpawnOptions[] = [];
  const host: Host = {
    ...createLocalHost(),
    id: "far",
    shell,
    exec: {
      run: async () => ({ stdout: "", stderr: "", exitCode: 0 }),
      spawn: async (options) => {
        spawned.push(options);
        await behave(options);
        return {
          pid: 4242,
          write: () => undefined,
          resize: () => undefined,
          kill: () => undefined,
          close: () => undefined,
        };
      },
    },
  };
  return { host, spawned };
}

describe("closing every terminal", () => {
  test("waits until a host somewhere else has been told to stop the shell", async () => {
    let told = false;
    const { host } = scripted(() => undefined);
    const slow: Host = {
      ...host,
      exec: {
        ...host.exec,
        spawn: async () => ({
          pid: 4242,
          write: () => undefined,
          resize: () => undefined,
          kill: async () => {
            await Bun.sleep(50);
            told = true;
          },
          close: () => undefined,
        }),
      },
    };
    const terminals = await manager(async () => slow);
    await terminals.start("p1", { cwd: workspace(), argv: ["cat"], host: "far" });
    await terminals.closeAll();
    expect(told).toBe(true);
  });
});

describe("what a terminal asks of another host", () => {
  test("sends only what pane-ade adds to the environment, never the server's own", async () => {
    const { host, spawned } = scripted(() => undefined);
    const terminals = await manager(async () => host);
    await terminals.start("p1", {
      cwd: workspace(),
      argv: ["cat"],
      host: "far",
      env: { EXTRA: "1" },
      cols: 90,
      rows: 20,
    });
    const [asked] = spawned;
    expect(asked?.env).toEqual({
      COLORTERM: "truecolor",
      PANE_ADE: "1",
      PANE_ADE_PANE_ID: "p1",
      EXTRA: "1",
    });
    expect(asked?.pty).toEqual({ cols: 90, rows: 20, name: "xterm-256color" });
    expect(asked?.command).toBe("cat");
  });

  test("runs the user's own shell there, not the one configured on this machine", async () => {
    const { host, spawned } = scripted(() => undefined, "/bin/zsh");
    const terminals = await manager(async () => host);
    await terminals.start("p1", { cwd: workspace(), host: "far" });
    expect(spawned[0]?.command).toBe("/bin/zsh");
  });

  test("starts the shell as it is, with no flags of its own, and a named command as given", async () => {
    // NOTE: The host's processes start from the user's login environment, so the shell needs no `-l`.
    const { host, spawned } = scripted(() => undefined, "/bin/zsh");
    const terminals = await manager(async () => host);
    await terminals.start("p1", { cwd: workspace(), host: "far" });
    await terminals.start("p2", { cwd: workspace(), host: "far", argv: ["cat", "-n"] });
    expect(spawned[0]?.args).toEqual([]);
    expect(spawned[1]?.args).toEqual(["-n"]);
  });

  test("the shell's first output and an immediate exit are not lost to the start call", async () => {
    const { host } = scripted((options) => {
      // NOTE: Over a wire these arrive before the reply that says the process started.
      options.onData?.(new TextEncoder().encode("banner\r\n"));
      options.onExit?.({ code: 3, signal: null });
    });
    const terminals = await manager(async () => host);
    const seen = collect(terminals);
    await terminals.start("p1", { cwd: workspace(), argv: ["sh"], host: "far" });
    await until(() => seen.exits.length === 1, "the exit");
    expect(seen.text()).toBe("banner\r\n");
    expect(seen.exits[0]).toEqual({ paneId: "p1", exitCode: 3 });
    expect(terminals.info("p1")).toMatchObject({ running: false, exitCode: 3, pid: 4242 });
  });

  test("a host that cannot start the process fails with the host's name and leaves no session", async () => {
    const { host } = scripted(() => {
      throw new Error("spawn failed");
    });
    const terminals = await manager(async () => host);
    const seen = collect(terminals);
    await expect(
      terminals.start("p1", { cwd: workspace(), argv: ["sh"], host: "far" }),
    ).rejects.toThrow("failed to start a terminal for pane p1 on host far: spawn failed");
    expect(terminals.info("p1")).toBeNull();
    expect(seen.exits).toEqual([{ paneId: "p1", exitCode: null }]);
  });

  test("a directory that is not on the host is an error, not a shell somewhere else", async () => {
    const terminals = await manager(async () => far);
    const missing = join(workspace(), "gone");
    await expect(
      terminals.start("p1", { cwd: missing, argv: ["cat"], host: "far" }),
    ).rejects.toThrow(`terminal cwd does not exist on host far: ${missing}`);
    expect(terminals.info("p1")).toBeNull();
  });

  test("a host that fails while the directory is checked is not reported as a missing directory", async () => {
    const broken: Host = {
      ...far,
      fs: {
        ...far.fs,
        stat: async () => {
          throw Object.assign(new Error("the connection to the host closed"), { code: "EIO" });
        },
      },
    };
    const terminals = await manager(async () => broken);
    await expect(
      terminals.start("p1", { cwd: workspace(), argv: ["cat"], host: "far" }),
    ).rejects.toThrow("the connection to the host closed");
  });

  test("a host that cannot be reached fails with the reason", async () => {
    const terminals = await manager(async () => {
      throw new Error("could not reach host far: Connection refused");
    });
    await expect(
      terminals.start("p1", { cwd: workspace(), argv: ["cat"], host: "far" }),
    ).rejects.toThrow("Connection refused");
    expect(terminals.info("p1")).toBeNull();
  });

  test.skipIf(process.platform === "win32")(
    "this machine is asked for like any other host, by name, and runs there",
    async () => {
      const asked: string[] = [];
      const terminals = await manager(async (hostId) => {
        asked.push(hostId);
        return { ...createLocalHost(), id: hostId };
      });
      const seen = collect(terminals);
      await terminals.start("p1", {
        cwd: workspace(),
        argv: ["sh", "-c", "echo here"],
        host: "local",
      });
      await terminals.start("p2", { cwd: workspace(), argv: ["sh", "-c", "echo here"] });
      await until(() => seen.exits.length === 2, "both exits");
      expect(asked).toEqual(["local", "local"]);
      expect(seen.text()).toContain("here");
    },
  );

  test("the configured shell is a path on this machine: only this machine's host runs it", async () => {
    const here = scripted(() => undefined, "/bin/zsh");
    const there = scripted(() => undefined, "/bin/zsh");
    const terminals = await manager(async (hostId) =>
      hostId === "local" ? { ...here.host, id: "local" } : there.host,
    );
    await terminals.start("p1", { cwd: workspace() });
    await terminals.start("p2", { cwd: workspace(), host: "far" });
    expect(here.spawned[0]?.command).toBe("/not/a/shell/on/the/host");
    expect(there.spawned[0]?.command).toBe("/bin/zsh");
  });
});
