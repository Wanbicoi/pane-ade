import { describe, expect, test } from "bun:test";
import { createTerminalRouter } from "./router.ts";

type TerminalRouterDeps = Parameters<typeof createTerminalRouter>[0];

function deps(overrides: Partial<TerminalRouterDeps> = {}): TerminalRouterDeps {
  return {
    terminals: {
      list: () => [],
      write: () => {},
      resize: () => {},
      kill: () => {},
      replay: () => null,
      isRunning: () => false,
    },
    app: {
      startPane: async () => {
        throw new Error("not stubbed");
      },
      restartPane: async () => {
        throw new Error("not stubbed");
      },
    },
    ...overrides,
  };
}

describe("terminal router", () => {
  test("read returns the scrollback as plain text and whether the shell runs", async () => {
    const caller = createTerminalRouter(
      deps({
        terminals: {
          ...deps().terminals,
          replay: () => ({ data: "\u001b[1mone\u001b[0m\r\ntwo\r\nthree", seq: 3 }),
          isRunning: () => true,
        },
      }),
    ).createCaller({});
    expect(await caller.read({ paneId: "p1", lines: 2 })).toEqual({
      running: true,
      text: "two\nthree",
    });
    expect(await caller.read({ paneId: "p1" })).toEqual({ running: true, text: "one\ntwo\nthree" });
  });

  test("list reads the terminal manager", async () => {
    const caller = createTerminalRouter(
      deps({
        terminals: {
          list: () => [
            {
              paneId: "p1",
              running: true,
              pid: 1,
              cwd: "/w",
              argv: [],
              cols: 80,
              rows: 24,
              startedAt: 1,
              exitCode: null,
            },
          ],
          write: () => {},
          resize: () => {},
          kill: () => {},
          replay: () => null,
          isRunning: () => true,
        },
      }),
    ).createCaller({});
    expect(await caller.list()).toEqual([
      {
        paneId: "p1",
        running: true,
        pid: 1,
        cwd: "/w",
        argv: [],
        cols: 80,
        rows: 24,
        startedAt: 1,
        exitCode: null,
      },
    ]);
  });

  test("input/resize/kill reach the terminal manager", async () => {
    const calls: Array<{
      op: string;
      paneId: string;
      data?: string;
      cols?: number;
      rows?: number;
    }> = [];
    const caller = createTerminalRouter(
      deps({
        terminals: {
          list: () => [],
          write: (paneId, data) => {
            calls.push({ op: "write", paneId, data });
          },
          resize: (paneId, cols, rows) => {
            calls.push({ op: "resize", paneId, cols, rows });
          },
          kill: (paneId) => {
            calls.push({ op: "kill", paneId });
          },
          replay: () => null,
          isRunning: () => false,
        },
      }),
    ).createCaller({});
    await caller.input({ paneId: "p1", data: "ls\n" });
    await caller.resize({ paneId: "p1", cols: 100, rows: 30 });
    await caller.kill({ paneId: "p1" });
    expect(calls).toEqual([
      { op: "write", paneId: "p1", data: "ls\n" },
      { op: "resize", paneId: "p1", cols: 100, rows: 30 },
      { op: "kill", paneId: "p1" },
    ]);
  });

  test("start does not report a running session when its info is unreadable", async () => {
    const replay = { data: "scrollback", seq: 3 };
    const caller = createTerminalRouter(
      deps({
        app: {
          startPane: async () => ({ info: null, started: true, replay }),
          restartPane: async () => {
            throw new Error("not stubbed");
          },
        },
      }),
    ).createCaller({});
    expect(await caller.start({ paneId: "p1", cols: 80, rows: 24 })).toEqual({
      started: true,
      replay,
      running: false,
    });
  });

  test("start reports not started, not an error, when no runtime backs the pane", async () => {
    const caller = createTerminalRouter(
      deps({ app: { ...deps().app, startPane: async () => undefined } }),
    ).createCaller({});
    await expect(caller.start({ paneId: "ghost" })).resolves.toEqual({
      started: false,
      replay: null,
      running: false,
    });
  });

  test("restart reports whether a runtime restarted", async () => {
    const restarted = createTerminalRouter(
      deps({ app: { ...deps().app, restartPane: async () => ({ info: { paneId: "p1" } }) } }),
    ).createCaller({});
    expect(await restarted.restart({ paneId: "p1" })).toBe(true);
    const missing = createTerminalRouter(
      deps({ app: { ...deps().app, restartPane: async () => undefined } }),
    ).createCaller({});
    expect(await missing.restart({ paneId: "ghost" })).toBe(false);
  });
});
