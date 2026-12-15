import { describe, expect, jest, mock, test } from "bun:test";
import type { Host } from "@pane-ade/sdk";
import { createLocalHost } from "@pane-ade/sdk/server";
import type { TerminalEvents, TerminalStartOptions } from "../shared/contract/index.ts";
import { type CoalesceOptions, OutputCoalescer } from "./coalesce.ts";
import { TerminalManager } from "./manager.ts";
import type { Session, SessionProcess } from "./session.ts";
import type { TerminalDb } from "./store.ts";

/*
 * NOTE: A synthetic PTY: the manager's transport (`startSession`) is replaced so
 * output, exit and the restart timeout can be driven without a real process.
 */
interface FakeStartOptions {
  paneId: string;
  opts: TerminalStartOptions;
  cwd: string;
  coalesce: CoalesceOptions | false;
  now: () => number;
  register(session: Session): void;
  onData(proc: SessionProcess, bytes: Uint8Array): void;
  onExit(proc: SessionProcess, exitCode: number | null): void;
  emitOutput(session: Session, data: string): void;
}

interface FakePty {
  session: Session;
  options: FakeStartOptions;
}

const ptys: FakePty[] = [];

const clock = {
  timers: new Map<number, () => void>(),
  next: 1,
  set(callback: () => void): number {
    const id = this.next++;
    this.timers.set(id, callback);
    return id;
  },
  clear(handle: number): void {
    this.timers.delete(handle);
  },
  tick(): void {
    const [id, callback] = [...this.timers.entries()][0] ?? [];
    if (id === undefined || !callback) return;
    this.timers.delete(id);
    callback();
  },
  reset(): void {
    this.timers.clear();
    this.next = 1;
  },
};

mock.module("./session-starter.ts", () => ({
  pickShell: () => "/bin/sh",
  requireCwd: async (_host: Host, _paneId: string, cwd: string) => cwd,
  startSession: async (options: FakeStartOptions): Promise<Session> => {
    let session: Session;
    const proc = { kill: () => {} } as unknown as Bun.Subprocess;
    session = {
      paneId: options.paneId,
      sessionId: `s${ptys.length + 1}`,
      proc,
      terminal: { write: () => {}, resize: () => {}, close: () => {} } as unknown as Bun.Terminal,
      filter: {
        push: (text: string) => ({
          clean: text,
          events: { reports: [], prompt: false, fullReset: false, query: false },
        }),
      } as unknown as Session["filter"],
      decoder: new TextDecoder(),
      cwd: options.cwd,
      argv: options.opts.argv ?? [],
      pid: 1000 + ptys.length,
      cols: 80,
      rows: 24,
      scrollback: "",
      seq: 0,
      output:
        options.coalesce === false
          ? null
          : new OutputCoalescer(
              (data) => options.emitOutput(session, data),
              options.coalesce,
              clock,
            ),
      startedAt: options.now(),
      exited: false,
      exitCode: null,
    };
    options.register(session);
    ptys.push({ session, options });
    return session;
  },
}));

function fakeDb(): TerminalDb {
  const query = {
    insertInto: () => query,
    updateTable: () => query,
    deleteFrom: () => query,
    values: () => query,
    set: () => query,
    where: () => query,
    execute: async () => [],
  };
  return query as unknown as TerminalDb;
}

/** NOTE: The session transport is replaced, so the host is only asked for; it is never run. */
const fakeHost: Host = createLocalHost();

function manager(coalesce: CoalesceOptions | false = false): TerminalManager {
  return new TerminalManager(fakeDb(), { shell: () => null }, coalesce, {
    now: Date.now,
    hostFor: async () => fakeHost,
  });
}

function lastPty(): FakePty {
  const pty = ptys.at(-1);
  if (!pty) throw new Error("no PTY was started");
  return pty;
}

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

async function hasSettled(promise: Promise<unknown>): Promise<boolean> {
  let settled = false;
  promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  await flush();
  return settled;
}

/** Lets what a restart awaits before it waits for the old PTY (the host, the directory) settle. */
async function flush(turns = 20): Promise<void> {
  for (let tick = 0; tick < turns; tick += 1) await Promise.resolve();
}

describe("terminal output sequencing", () => {
  test("a coalesced batch advances the seq once and replay reports the last seq", async () => {
    const terminals = manager({ intervalMs: 12, maxChars: 1000 });
    const output: TerminalEvents["output"][] = [];
    terminals.onOutput((event) => output.push(event));
    try {
      await terminals.start("p1", { cwd: "/w", argv: ["/bin/sh"] });
      const { session, options } = lastPty();

      options.onData(session.proc, bytes("a"));
      options.onData(session.proc, bytes("b"));
      options.onData(session.proc, bytes("c"));

      expect(output).toEqual([{ paneId: "p1", data: "a", seq: 1 }]);
      expect(terminals.replay("p1")).toEqual({ data: "a", seq: 1 });

      clock.tick();

      expect(output).toEqual([
        { paneId: "p1", data: "a", seq: 1 },
        { paneId: "p1", data: "bc", seq: 2 },
      ]);
      expect(terminals.replay("p1")).toEqual({ data: "abc", seq: 2 });
    } finally {
      clock.reset();
      terminals.closeAll();
    }
  });

  test("unbatched output advances the seq per chunk", async () => {
    const terminals = manager();
    const output: TerminalEvents["output"][] = [];
    terminals.onOutput((event) => output.push(event));
    try {
      await terminals.start("p1", { cwd: "/w", argv: ["/bin/sh"] });
      const { session, options } = lastPty();

      options.onData(session.proc, bytes("a"));
      options.onData(session.proc, bytes("b"));

      expect(output.map((event) => [event.data, event.seq])).toEqual([
        ["a", 1],
        ["b", 2],
      ]);
    } finally {
      terminals.closeAll();
    }
  });
});

describe("terminal restart timeout", () => {
  test("waits 3s for the old PTY before starting the new one", async () => {
    jest.useFakeTimers();
    const terminals = manager();
    try {
      await terminals.start("p1", { cwd: "/w", argv: ["/bin/sh"] });
      const first = lastPty();

      const restarting = terminals.restart("p1", { cwd: "/w", argv: ["/bin/sh"] });
      await flush();

      jest.advanceTimersByTime(2_999);
      expect(await hasSettled(restarting)).toBe(false);

      // NOTE: The fake kill never ends the old PTY, so the restart times out and
      // refuses to start a second session on a pane that still reports running.
      jest.advanceTimersByTime(1);
      await expect(restarting).rejects.toThrow("terminal already running for pane p1");
      expect(terminals.isRunning("p1")).toBe(true);
      expect(terminals.info("p1")?.pid).toBe(first.session.pid);

      // NOTE: A late exit still ends the old session, and the pane recovers.
      first.options.onExit(first.session.proc, 0);
      expect(terminals.isRunning("p1")).toBe(false);
      const restarted = await terminals.restart("p1", { cwd: "/w", argv: ["/bin/sh"] });
      expect(restarted.running).toBe(true);
      expect(restarted.pid).not.toBe(first.session.pid);
    } finally {
      jest.useRealTimers();
      clock.reset();
      terminals.closeAll();
    }
  });

  test("an exit before the timeout settles the restart without waiting", async () => {
    jest.useFakeTimers();
    const terminals = manager();
    try {
      await terminals.start("p1", { cwd: "/w", argv: ["/bin/sh"] });
      const first = lastPty();

      const restarting = terminals.restart("p1", { cwd: "/w", argv: ["/bin/sh"] });
      await flush();
      first.options.onExit(first.session.proc, 0);

      expect(await hasSettled(restarting)).toBe(true);
      expect((await restarting).running).toBe(true);

      // The first restart's 3000 ms timeout would fire 2000 ms after this point, while a second
      // restart waits for the session the first one started. If that timeout were still armed, it
      // would drop the second restart's waiter, and the second session's exit would not settle it.
      const second = lastPty();
      jest.advanceTimersByTime(1_000);
      const restartingAgain = terminals.restart("p1", { cwd: "/w", argv: ["/bin/sh"] });
      await flush();
      jest.advanceTimersByTime(2_000);
      second.options.onExit(second.session.proc, 0);

      expect(await hasSettled(restartingAgain)).toBe(true);
      expect((await restartingAgain).running).toBe(true);
    } finally {
      jest.useRealTimers();
      clock.reset();
      terminals.closeAll();
    }
  });
});
