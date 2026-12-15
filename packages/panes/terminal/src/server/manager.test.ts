import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Host, type HostSpawnOptions, PaneAdeError } from "@pane-ade/sdk";
import { createLocalHost } from "@pane-ade/sdk/server";
import type { TerminalStartOptions } from "../shared/contract/index.ts";
import { TerminalManager } from "./manager.ts";
import { openTerminalStorage } from "./storage.ts";

const dirs: string[] = [];

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), "pane-ade-terminal-"));
  dirs.push(dir);
  return dir;
}

async function manager(host: Host = createLocalHost()): Promise<TerminalManager> {
  return new TerminalManager(await openTerminalStorage(":memory:"), { shell: () => null }, false, {
    now: Date.now,
    hostFor: async () => host,
  });
}

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true });
});

describe("terminal start directory", () => {
  test("start without a cwd is an error, not a session in the server cwd", async () => {
    const terminals = await manager();
    try {
      await expect(
        terminals.start("p1", { argv: ["cat"] } as unknown as TerminalStartOptions),
      ).rejects.toBeInstanceOf(PaneAdeError);
      expect(await terminals.info("p1")).toBeNull();
    } finally {
      terminals.closeAll();
    }
  });

  test("start in a directory that no longer exists is an error", async () => {
    const terminals = await manager();
    const dir = workspace();
    rmSync(dir, { recursive: true, force: true });
    try {
      await expect(terminals.start("p1", { cwd: dir, argv: ["cat"] })).rejects.toBeInstanceOf(
        PaneAdeError,
      );
      expect(await terminals.info("p1")).toBeNull();
    } finally {
      terminals.closeAll();
    }
  });

  test.skipIf(process.platform === "win32")(
    "restart with a deleted cwd fails without killing the running session",
    async () => {
      const terminals = await manager();
      const dir = workspace();
      try {
        await terminals.start("p1", { cwd: dir, argv: ["cat"] });
        rmSync(dir, { recursive: true, force: true });
        await expect(terminals.restart("p1", { cwd: dir, argv: ["cat"] })).rejects.toBeInstanceOf(
          PaneAdeError,
        );
        expect(await terminals.isRunning("p1")).toBe(true);
      } finally {
        terminals.closeAll();
      }
    },
  );

  test.skipIf(process.platform === "win32")(
    "start and restart in an existing directory work",
    async () => {
      const terminals = await manager();
      const dir = workspace();
      try {
        const first = await terminals.start("p1", { cwd: dir, argv: ["cat"] });
        expect(first.cwd).toBe(dir);
        const second = await terminals.restart("p1", { cwd: dir, argv: ["cat"] });
        expect([second.cwd, second.running]).toEqual([dir, true]);
      } finally {
        terminals.closeAll();
      }
    },
  );

  test.skipIf(process.platform === "win32")(
    "two concurrent restarts both settle when the session exits",
    async () => {
      const terminals = await manager();
      const dir = workspace();
      try {
        await terminals.start("p1", { cwd: dir, argv: ["cat"] });
        const [first, second] = await Promise.all([
          terminals.restart("p1", { cwd: dir, argv: ["cat"] }),
          terminals.restart("p1", { cwd: dir, argv: ["cat"] }),
        ]);
        expect([first.running, second.running]).toEqual([true, true]);
        expect(terminals.list().filter((session) => session.paneId === "p1")).toHaveLength(1);
      } finally {
        terminals.closeAll();
      }
    },
  );
});

describe("terminal clock", () => {
  test.skipIf(process.platform === "win32")(
    "stamps a session with the injected clock",
    async () => {
      const dir = workspace();
      const terminals = new TerminalManager(
        await openTerminalStorage(":memory:"),
        { shell: () => null },
        false,
        { now: () => 4_000, hostFor: async () => createLocalHost() },
      );
      try {
        await terminals.start("p1", { cwd: dir, argv: ["cat"] });
        expect((await terminals.info("p1"))?.startedAt).toBe(4_000);
      } finally {
        terminals.closeAll();
      }
    },
  );
});

describe("terminal environment", () => {
  test.skipIf(process.platform === "win32")(
    "a PTY starts from the environment of this machine's host",
    async () => {
      const dir = workspace();
      const terminals = await manager(
        createLocalHost({
          environment: { PATH: process.env.PATH ?? "", PANE_ADE_TEST_ENV: "injected" },
        }),
      );
      try {
        const output: string[] = [];
        terminals.onOutput((event) => output.push(event.data));
        await terminals.start("p1", {
          cwd: dir,
          argv: ["/bin/sh", "-c", 'printf %s "$PANE_ADE_TEST_ENV"'],
        });
        await new Promise<void>((resolve) => {
          const off = terminals.onExit(() => {
            off();
            resolve();
          });
        });
        expect(output.join("")).toContain("injected");
      } finally {
        terminals.closeAll();
      }
    },
  );

  test.skipIf(process.platform === "win32")(
    "a local PTY ends with the manager that started it, as a child of this process does",
    async () => {
      const terminals = await manager();
      const info = await terminals.start("p1", { cwd: workspace(), argv: ["cat"] });
      const pid = info.pid ?? 0;
      const alive = (): boolean => {
        try {
          process.kill(pid, 0);
          return true;
        } catch {
          return false;
        }
      };
      expect(alive()).toBe(true);
      await terminals.closeAll();
      const deadline = Date.now() + 5000;
      while (alive() && Date.now() < deadline) await Bun.sleep(10);
      expect(alive()).toBe(false);
    },
  );
});

/** NOTE: A host that records what it is asked to spawn and refuses, so only the request is observed. */
function refusingHost(base: Record<string, string>): { host: Host; spawns: HostSpawnOptions[] } {
  const spawns: HostSpawnOptions[] = [];
  const local = createLocalHost({ environment: base });
  return {
    spawns,
    host: {
      ...local,
      exec: {
        ...local.exec,
        spawn: async (options) => {
          spawns.push(options);
          throw new Error("fake spawn");
        },
      },
    },
  };
}

describe("terminal host", () => {
  test("two stacks start their PTYs on their own host", async () => {
    const dir = workspace();
    const first = refusingHost({ PATH: process.env.PATH ?? "", PANE_ADE_STACK: "one" });
    const second = refusingHost({ PATH: process.env.PATH ?? "", PANE_ADE_STACK: "two" });
    const one = await manager(first.host);
    const two = await manager(second.host);
    try {
      await expect(one.start("p1", { cwd: dir, argv: ["/bin/sh", "-c", "true"] })).rejects.toThrow(
        "failed to start a terminal",
      );
      expect(first.spawns).toHaveLength(1);
      expect(second.spawns).toEqual([]);
      expect(first.spawns[0]).toMatchObject({
        command: "/bin/sh",
        args: ["-c", "true"],
        cwd: dir,
        env: { PANE_ADE: "1", PANE_ADE_PANE_ID: "p1", COLORTERM: "truecolor" },
        pty: { name: "xterm-256color", cols: 80, rows: 24 },
      });

      await expect(two.start("p2", { cwd: dir, argv: ["/bin/cat"] })).rejects.toThrow(
        "failed to start a terminal",
      );
      expect(second.spawns).toHaveLength(1);
      expect(first.spawns).toHaveLength(1);
      expect(second.spawns[0]).toMatchObject({ env: { PANE_ADE_PANE_ID: "p2" } });
    } finally {
      one.closeAll();
      two.closeAll();
    }
  });
});
