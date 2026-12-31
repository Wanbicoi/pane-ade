import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Host, HostSpawnOptions } from "@pane-ade/sdk";
import { createLocalHost } from "../../../../kernel/host/src/index.ts";
import type { AcpBackend } from "../shared/contract/index.ts";
import { agentEnvironment, agentProcessOnHost, agentProcessWith, selfBackend } from "./backend.ts";

const far: Host = { ...createLocalHost(), id: "far" };

function backend(command: string, ...args: string[]): AcpBackend {
  return { command, args, env: {} };
}

/** A program that stays up reading its input: `cat` is not on Windows, so this runtime reads it there. */
const READER: AcpBackend =
  process.platform === "win32"
    ? backend(process.execPath, "-e", "process.stdin.resume()")
    : backend("cat", "-");

async function tell(agent: ReturnType<typeof agentProcessOnHost>, text: string): Promise<void> {
  const writer = agent.input.getWriter();
  await writer.write(new TextEncoder().encode(text));
  writer.releaseLock();
}

async function heard(
  agent: ReturnType<typeof agentProcessOnHost>,
  length: number,
): Promise<string> {
  const reader = agent.output.getReader();
  const decoder = new TextDecoder();
  let text = "";
  const deadline = Date.now() + 5000;
  while (text.length < length && Date.now() < deadline) {
    const next = await Promise.race([reader.read(), Bun.sleep(500).then(() => null)]);
    if (next === null) continue;
    if (next.done) break;
    text += decoder.decode(next.value, { stream: true });
  }
  reader.releaseLock();
  return text;
}

function recording(spawned: HostSpawnOptions[], substitute?: Partial<HostSpawnOptions>): Host {
  return {
    ...far,
    exec: {
      ...far.exec,
      spawn: async (options) => {
        spawned.push(options);
        return far.exec.spawn({ ...options, ...substitute });
      },
    },
  };
}

describe("an agent that runs on a host", () => {
  test.skipIf(process.platform === "win32")(
    "what is written reaches the agent and what it says comes back",
    async () => {
      const agent = agentProcessOnHost(Promise.resolve(far), backend("cat"), tmpdir(), "p1");
      try {
        await tell(agent, '{"id":1}\n');
        await tell(agent, '{"id":2}\n');
        expect(await heard(agent, 18)).toBe('{"id":1}\n{"id":2}\n');
      } finally {
        agent.dispose();
      }
    },
  );

  test("an agent that speaks or exits after the reader closed its output throws nothing", async () => {
    // NOTE: The ACP connection cancels the output when it closes; the host's callbacks still fire,
    // and one that throws there is an unhandled rejection that ends the whole agent service.
    const spawned: HostSpawnOptions[] = [];
    const fake: Host = {
      ...far,
      exec: {
        ...far.exec,
        spawn: async (spawn) => {
          spawned.push(spawn);
          return {
            pid: null,
            write: () => undefined,
            resize: () => undefined,
            close: () => undefined,
            kill: () => undefined,
          };
        },
      },
    };
    const agent = agentProcessOnHost(Promise.resolve(fake), backend("agent"), tmpdir(), "p1");
    await Bun.sleep(20);
    await agent.output.cancel();
    const process = spawned[0];
    if (process === undefined) throw new Error("the agent was not started");
    expect(() => process.onData?.(new TextEncoder().encode("late\n"))).not.toThrow();
    expect(() => process.onExit?.({ code: 0, signal: null })).not.toThrow();
    expect(await agent.exited).toContain("exited (0)");
  });

  test.skipIf(process.platform === "win32")(
    "writes made before the host is reached wait for the process instead of being lost",
    async () => {
      let reach: (host: Host) => void = () => undefined;
      const reached = new Promise<Host>((resolve) => {
        reach = resolve;
      });
      const agent = agentProcessOnHost(reached, backend("cat"), tmpdir(), "p1");
      try {
        const written = tell(agent, "early\n");
        await Bun.sleep(50);
        reach(far);
        await written;
        expect(await heard(agent, 6)).toBe("early\n");
      } finally {
        agent.dispose();
      }
    },
  );

  test("runs in the directory on the host with only the pane's markers added to the environment", async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "pane-ade-agent-")));
    const spawned: HostSpawnOptions[] = [];
    const agent = agentProcessOnHost(
      Promise.resolve(recording(spawned)),
      { command: "cat", args: ["-"], env: { TOKEN: "t" } },
      dir,
      "pane-7",
    );
    try {
      await Bun.sleep(100);
      expect(spawned).toHaveLength(1);
      expect(spawned[0]).toMatchObject({ command: "cat", args: ["-"], cwd: dir });
      expect(spawned[0]?.env).toEqual({ PANE_ADE: "1", PANE_ADE_PANE_ID: "pane-7", TOKEN: "t" });
    } finally {
      agent.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the listen address the server was started with reaches the agent, and nothing else from the shell does", async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "pane-ade-agent-")));
    const spawned: HostSpawnOptions[] = [];
    const base = recording(spawned);
    let spawnReturned: () => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      spawnReturned = resolve;
    });
    const watched: Host = {
      ...base,
      exec: {
        ...base.exec,
        spawn: async (options) => {
          const process = await base.exec.spawn(options);
          spawnReturned();
          return process;
        },
      },
    };
    const agent = agentProcessWith({
      host: Promise.resolve(watched),
      backend: READER,
      cwd: dir,
      paneId: "pane-7",
      agent: "claude",
      inherited: { PANE_ADE_HOST: "127.0.0.1", PANE_ADE_PORT: "4700", OTHER: "x" },
    });
    try {
      await started;
      expect(spawned[0]?.env).toEqual({
        PANE_ADE: "1",
        PANE_ADE_PANE_ID: "pane-7",
        PANE_ADE_HOST: "127.0.0.1",
        PANE_ADE_PORT: "4700",
      });
    } finally {
      agent.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test.skipIf(process.platform === "win32")(
    "a pane with no backend runs the helper's own adapter on another host, pointed at the Claude the host has installed",
    async () => {
      const spawned: HostSpawnOptions[] = [];
      const base = recording(spawned, { command: "cat", args: [] });
      let spawnReturned: () => void = () => undefined;
      const started = new Promise<void>((resolve) => {
        spawnReturned = resolve;
      });
      const given: Host = {
        ...base,
        helper: "/cache/pane-ade-host",
        exec: {
          ...base.exec,
          spawn: async (options) => {
            const process = await base.exec.spawn(options);
            spawnReturned();
            return process;
          },
          run: async () => ({ stdout: "/home/u/.local/bin/claude\n", stderr: "", exitCode: 0 }),
        },
      };
      const agent = agentProcessOnHost(Promise.resolve(given), null, tmpdir(), "p1");
      try {
        await started;
        expect(spawned[0]?.command).toBe("/cache/pane-ade-host");
        expect(spawned[0]?.args).toEqual(["agent-claude"]);
        expect(spawned[0]?.env).toEqual({
          PANE_ADE: "1",
          PANE_ADE_PANE_ID: "p1",
          CLAUDE_CODE_EXECUTABLE: "/home/u/.local/bin/claude",
        });
      } finally {
        agent.dispose();
      }
    },
  );

  test("a host with no Claude on its login PATH ends the agent with the reason", async () => {
    const broken: Host = {
      ...far,
      helper: "/cache/pane-ade-host",
      exec: { ...far.exec, run: async () => ({ stdout: "", stderr: "", exitCode: 1 }) },
    };
    const agent = agentProcessOnHost(Promise.resolve(broken), null, tmpdir(), "p1");
    expect(await agent.exited).toBe(
      "could not start claude-agent-acp: claude is not on the login PATH of host far: install Claude Code there",
    );
  });

  test.skipIf(process.platform === "win32")(
    "a codex pane on another host runs the helper's own adapter, pointed at the Codex the host has installed",
    async () => {
      const spawned: HostSpawnOptions[] = [];
      const base = recording(spawned, { command: "cat", args: [] });
      const given: Host = {
        ...base,
        helper: "/cache/pane-ade-host",
        exec: {
          ...base.exec,
          run: async (_command, args) => ({
            stdout: args.join(" ").includes("command -v codex") ? "/opt/bin/codex\n" : "",
            stderr: "",
            exitCode: 0,
          }),
        },
      };
      const agent = agentProcessOnHost(Promise.resolve(given), null, tmpdir(), "p1", "codex");
      try {
        await Bun.sleep(100);
        expect(spawned[0]?.command).toBe("/cache/pane-ade-host");
        expect(spawned[0]?.args).toEqual(["agent-codex"]);
        expect(spawned[0]?.env).toEqual({
          PANE_ADE: "1",
          PANE_ADE_PANE_ID: "p1",
          CODEX_PATH: "/opt/bin/codex",
        });
      } finally {
        agent.dispose();
      }
    },
  );

  test("a Windows host is asked with where.exe, and the .exe among its matches runs", async () => {
    const spawned: HostSpawnOptions[] = [];
    const base = recording(spawned, { command: "cat", args: [] });
    const asked: string[][] = [];
    const windows: Host = {
      ...base,
      home: "C:/Users/paneade",
      helper: "C:\\Users\\paneade\\.cache\\pane-ade\\h.exe",
      exec: {
        ...base.exec,
        run: async (command, args) => {
          asked.push([command, ...args]);
          return {
            stdout:
              "C:\\Users\\paneade\\bin\\claude.cmd\r\nC:\\Users\\paneade\\bin\\claude.exe\r\n",
            stderr: "",
            exitCode: 0,
          };
        },
      },
    };
    const agent = agentProcessOnHost(Promise.resolve(windows), null, tmpdir(), "p1");
    try {
      await Bun.sleep(100);
      expect(asked).toEqual([["where.exe", "claude"]]);
      expect(spawned[0]?.command).toBe(windows.helper ?? "");
      expect(spawned[0]?.env?.CLAUDE_CODE_EXECUTABLE).toBe("C:\\Users\\paneade\\bin\\claude.exe");
    } finally {
      agent.dispose();
    }
  });

  test("a host with no Codex on its login PATH ends a codex chat with the reason", async () => {
    const broken: Host = {
      ...far,
      helper: "/cache/pane-ade-host",
      exec: { ...far.exec, run: async () => ({ stdout: "", stderr: "", exitCode: 1 }) },
    };
    const agent = agentProcessOnHost(Promise.resolve(broken), null, tmpdir(), "p1", "codex");
    expect(await agent.exited).toBe(
      "could not start codex-acp: codex is not on the login PATH of host far: install Codex there",
    );
  });

  test("a pane with no backend asks a host that was given nothing for the Claude adapter it has installed", async () => {
    const spawned: HostSpawnOptions[] = [];
    const agent = agentProcessOnHost(
      Promise.resolve(recording(spawned, { command: "cat", args: [] })),
      null,
      tmpdir(),
      "p1",
    );
    try {
      await Bun.sleep(100);
      expect(spawned[0]?.command).toBe("claude-agent-acp");
    } finally {
      agent.dispose();
    }
  });

  test("a codex pane asks another host for the codex adapter it has installed", async () => {
    const spawned: HostSpawnOptions[] = [];
    const agent = agentProcessOnHost(
      Promise.resolve(recording(spawned, { command: "cat", args: [] })),
      null,
      tmpdir(),
      "p1",
      "codex",
    );
    try {
      await Bun.sleep(100);
      expect(spawned[0]?.command).toBe("codex-acp");
    } finally {
      agent.dispose();
    }
  });

  test("a codex pane on this machine's host runs the codex adapter bundled with pane-ade", async () => {
    const here = createLocalHost();
    const spawned: HostSpawnOptions[] = [];
    const recorded: Host = {
      ...here,
      exec: {
        ...here.exec,
        spawn: async (options) => {
          spawned.push(options);
          return here.exec.spawn({ ...options, command: "cat", args: [] });
        },
      },
    };
    const agent = agentProcessOnHost(Promise.resolve(recorded), null, tmpdir(), "p1", "codex");
    try {
      await Bun.sleep(100);
      expect(spawned[0]?.command).toBe(process.execPath);
      expect(spawned[0]?.args[0]).toMatch(/codex-acp.*index\.js$/);
      expect(existsSync(spawned[0]?.args[0] ?? "")).toBe(true);
    } finally {
      agent.dispose();
    }
  });

  test("a pane with no backend on this machine's host runs the adapter bundled with pane-ade", async () => {
    const here = createLocalHost();
    const spawned: HostSpawnOptions[] = [];
    const recorded: Host = {
      ...here,
      exec: {
        ...here.exec,
        spawn: async (options) => {
          spawned.push(options);
          return here.exec.spawn({ ...options, command: "cat", args: [] });
        },
      },
    };
    const agent = agentProcessOnHost(Promise.resolve(recorded), null, tmpdir(), "p1");
    try {
      await Bun.sleep(100);
      expect(spawned[0]?.command).toBe(process.execPath);
      expect(spawned[0]?.args[0]).toMatch(/claude-agent-acp.*index\.js$/);
    } finally {
      agent.dispose();
    }
  });

  test("a program that is not on the host ends the agent with the reason", async () => {
    const agent = agentProcessOnHost(
      Promise.resolve(far),
      backend("pane-ade-no-such-agent"),
      tmpdir(),
      "p1",
    );
    expect(await agent.exited).toMatch(/^could not start pane-ade-no-such-agent: /);
  });

  test("a host that cannot be reached ends the agent with the reason", async () => {
    const agent = agentProcessOnHost(
      Promise.reject(new Error("could not reach host far: Connection refused")),
      backend("cat"),
      tmpdir(),
      "p1",
    );
    expect(await agent.exited).toBe(
      "could not start cat: could not reach host far: Connection refused",
    );
  });

  test.skipIf(process.platform === "win32")(
    "an agent that exits ends with its code and what it printed on standard error",
    async () => {
      const agent = agentProcessOnHost(
        Promise.resolve(far),
        backend("sh", "-c", "echo 'no key' >&2; exit 3"),
        tmpdir(),
        "p1",
      );
      expect(await agent.exited).toBe("sh exited (3): no key");
    },
  );

  test.skipIf(process.platform === "win32")("its output ends when the agent does", async () => {
    const agent = agentProcessOnHost(
      Promise.resolve(far),
      backend("sh", "-c", "printf bye"),
      tmpdir(),
      "p1",
    );
    const reader = agent.output.getReader();
    let text = "";
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      text += new TextDecoder().decode(next.value);
    }
    expect(text).toBe("bye");
  });

  test.skipIf(process.platform === "win32")("disposing stops the agent on the host", async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "pane-ade-agent-pid-")));
    const marker = join(dir, "pid");
    const agent = agentProcessOnHost(
      Promise.resolve(far),
      backend("sh", "-c", `echo $$ > ${marker}; exec sleep 30`),
      tmpdir(),
      "p1",
    );
    try {
      const deadline = Date.now() + 5000;
      while (!(await Bun.file(marker).exists()) && Date.now() < deadline) await Bun.sleep(10);
      await Bun.sleep(50);
      const pid = Number((await Bun.file(marker).text()).trim());
      expect(pid).toBeGreaterThan(0);
      const alive = (): boolean => {
        try {
          process.kill(pid, 0);
          return true;
        } catch {
          return false;
        }
      };
      expect(alive()).toBe(true);
      agent.dispose();
      while (alive() && Date.now() < deadline) await Bun.sleep(20);
      expect(alive()).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("agentEnvironment", () => {
  test("names the chat's own pane and marks the process as inside pane-ade", () => {
    const env = agentEnvironment("pane-7", {});
    expect(env).toEqual({ PANE_ADE: "1", PANE_ADE_PANE_ID: "pane-7" });
  });

  test("a backend's own variables win over the defaults", () => {
    const env = agentEnvironment("pane-7", { PANE_ADE_PANE_ID: "other", KEY: "v" });
    expect(env).toMatchObject({ PANE_ADE_PANE_ID: "other", KEY: "v" });
  });

  test("the server's listen address reaches the agent, so ctl in its shell finds that server", () => {
    const env = agentEnvironment(
      "pane-7",
      {},
      { PANE_ADE_HOST: "127.0.0.1", PANE_ADE_PORT: "4700", OTHER: "x" },
    );
    expect(env).toEqual({
      PANE_ADE: "1",
      PANE_ADE_PANE_ID: "pane-7",
      PANE_ADE_HOST: "127.0.0.1",
      PANE_ADE_PORT: "4700",
    });
  });

  test("the client-reachable URL reaches the agent beside the bind address", () => {
    const env = agentEnvironment(
      "pane-7",
      {},
      { PANE_ADE_HOST: "0.0.0.0", PANE_ADE_PORT: "4700", PANE_ADE_URL: "http://172.28.0.1:4700" },
    );
    expect(env).toMatchObject({
      PANE_ADE_HOST: "0.0.0.0",
      PANE_ADE_URL: "http://172.28.0.1:4700",
    });
  });
});

describe("the compiled program's own adapter", () => {
  beforeEach(() => {
    process.env.PANE_ADE_SELF = JSON.stringify(["/opt/pane-ade/bun", "/opt/pane-ade/cli.ts"]);
  });
  afterEach(() => {
    delete process.env.PANE_ADE_SELF;
  });

  test("runs the program's own agent-claude and agent-codex commands", () => {
    expect(selfBackend("claude")).toMatchObject({
      command: "/opt/pane-ade/bun",
      args: ["/opt/pane-ade/cli.ts", "agent-claude"],
    });
    expect(selfBackend("codex").args).toEqual(["/opt/pane-ade/cli.ts", "agent-codex"]);
  });

  test("names the agent program the user has on the PATH, when there is one", () => {
    const found = Bun.which("claude");
    expect(selfBackend("claude").env).toEqual(
      found === null ? {} : { CLAUDE_CODE_EXECUTABLE: found },
    );
  });
});
