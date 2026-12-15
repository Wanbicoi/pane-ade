import { type Host, LOCAL_HOST_ID, PaneAdeError } from "@pane-ade/sdk";
import type {
  TerminalEvents,
  TerminalService,
  TerminalSessionInfo,
  TerminalStartOptions,
} from "../shared/contract/index.ts";
import { type CoalesceOptions, DEFAULT_COALESCE } from "./coalesce.ts";
import { EventBus } from "./event-bus.ts";
import { OSC_7501_REPLY } from "./osc7501.ts";
import { describe, type Session, type SessionProcess, trimScrollback } from "./session.ts";
import { pickShell, requireCwd, startSession } from "./session-starter.ts";
import type { TerminalDb } from "./store.ts";

interface TerminalManagerDeps {
  now: () => number;
  /**
   * NOTE: Finds the host a terminal runs on, this machine's included. The process of a local
   * host stays in this process, so a local PTY ends with it; another host's is the
   * kernel's to stop when this process ends.
   */
  hostFor: (hostId: string) => Promise<Host>;
}

export class TerminalManager implements TerminalService {
  private readonly events = new EventBus<TerminalEvents>();
  private sessions = new Map<string, Session>();
  private restartWaiters = new Map<string, () => void>();
  private restarts = new Map<string, Promise<TerminalSessionInfo>>();

  constructor(
    private readonly db: TerminalDb,
    private readonly config: { shell: () => string | null },
    private readonly coalesce: CoalesceOptions | false = DEFAULT_COALESCE,
    private readonly deps: TerminalManagerDeps,
  ) {}

  // @unit terminal.on-start Subscribe to PTY spawns
  onStart(handler: (event: TerminalEvents["started"]) => void): () => void {
    return this.events.on("started", handler);
  }

  // @unit terminal.on-output Subscribe to PTY output
  onOutput(handler: (event: TerminalEvents["output"]) => void): () => void {
    return this.events.on("output", handler);
  }

  // @unit terminal.on-report Subscribe to OSC 7501 reports
  onReport(handler: (event: TerminalEvents["report"]) => void): () => void {
    return this.events.on("report", handler);
  }

  // @unit terminal.on-prompt Subscribe to shell prompt signals
  onPrompt(handler: (event: TerminalEvents["prompt"]) => void): () => void {
    return this.events.on("prompt", handler);
  }

  // @unit terminal.on-reset Subscribe to full-reset signals
  onReset(handler: (event: TerminalEvents["reset"]) => void): () => void {
    return this.events.on("reset", handler);
  }

  // @unit terminal.on-exit Subscribe to PTY exits
  onExit(handler: (event: TerminalEvents["exit"]) => void): () => void {
    return this.events.on("exit", handler);
  }

  // @unit terminal.handle-data Filter and route PTY output
  private handleData(paneId: string, session: Session, bytes: Uint8Array): void {
    // @call terminal.osc-filter-push Filter OSC 7501
    const { clean, events } = session.filter.push(session.decoder.decode(bytes, { stream: true }));
    if (events.query) session.terminal.write(OSC_7501_REPLY);
    const hasEvents = events.reports.length > 0 || events.prompt || events.fullReset;
    // NOTE: Output from earlier chunks goes out first, so no event overtakes it.
    // @call terminal.coalesce-flush Send earlier output before the event
    if (hasEvents) session.output?.flush();
    for (const report of events.reports) {
      this.events.emit("report", { paneId, report });
    }
    if (events.prompt) this.events.emit("prompt", { paneId });
    if (events.fullReset) this.events.emit("reset", { paneId });
    if (clean.length === 0) return;
    // @call terminal.coalesce-push Batch the output
    if (session.output) session.output.push(clean);
    // @call terminal.emit-output Number the output and record scrollback
    else this.emitOutput(session, clean);
  }

  // @unit terminal.emit-output Number a batch of output and record it in scrollback
  // Seq and scrollback advance only when a batch is emitted, so a
  // replay never contains output the client has not been sent a seq for.
  private emitOutput(session: Session, data: string): void {
    session.seq += 1;
    session.scrollback = trimScrollback(session.scrollback + data);
    this.events.emit("output", { paneId: session.paneId, data, seq: session.seq });
  }

  // @unit terminal.finish-session Finish a terminal session
  private async finishSession(
    paneId: string,
    exitCode: number | null,
    proc: SessionProcess,
  ): Promise<void> {
    const session = this.sessions.get(paneId);
    // NOTE: A late exit of a replaced process must not end its successor.
    if (!session || session.exited || session.proc !== proc) return;
    session.exited = true;
    session.exitCode = exitCode;
    // NOTE: Pending output must reach subscribers before the exit does.
    // @call terminal.coalesce-flush Send the last output before the exit
    session.output?.flush();
    // @call terminal.coalesce-dispose Close the output window
    session.output?.dispose();
    try {
      session.terminal.close();
    } catch {}
    const waiter = this.restartWaiters.get(paneId);
    if (waiter) waiter();
    await this.db
      .updateTable("terminal_sessions")
      .set({ ended_at: this.deps.now(), exit_code: exitCode })
      .where("pane_id", "=", paneId)
      .where("ended_at", "is", null)
      .execute()
      .catch(() => {});
    this.events.emit("exit", { paneId, exitCode });
  }

  // @unit terminal.resolve-shell Resolve the shell this machine runs
  async resolveShell(): Promise<string> {
    // @call terminal.find-host Reach this machine's host
    const host = await this.deps.hostFor(LOCAL_HOST_ID);
    // @call terminal.pick-shell Pick the configured shell, else the host's own
    return pickShell(host, this.config.shell());
  }

  // @unit terminal.is-running Check whether a terminal is running
  isRunning(paneId: string): boolean {
    return this.sessions.get(paneId)?.exited === false;
  }

  // @unit terminal.replay Replay terminal scrollback
  replay(paneId: string): { data: string; seq: number } | null {
    const session = this.sessions.get(paneId);
    if (!session || session.seq === 0 || session.scrollback.length === 0) return null;
    return { data: session.scrollback, seq: session.seq };
  }

  // @unit terminal.info Get terminal session info
  info(paneId: string): TerminalSessionInfo | null {
    const session = this.sessions.get(paneId);
    return session ? describe(session) : null;
  }

  // @unit terminal.list List terminal sessions
  list(): TerminalSessionInfo[] {
    return [...this.sessions.values()].map(describe);
  }

  // @unit terminal.start Start a PTY session
  // The same session on every host: output filtering, scrollback and persistence, with
  // the process on the host the workspace runs on (this machine's included). A host
  // that cannot be reached, or a directory that is not there, fails the start before
  // any session exists; a process the host cannot start ends it with an exit.
  async start(paneId: string, opts: TerminalStartOptions): Promise<TerminalSessionInfo> {
    if (this.isRunning(paneId)) {
      throw new PaneAdeError(`terminal already running for pane ${paneId}`);
    }
    // @call terminal.find-host Reach the host the workspace runs on
    const host = await this.findHost(opts);
    // @call terminal.require-cwd Validate the working directory there
    const cwd = await requireCwd(host, paneId, opts.cwd);
    this.sessions.delete(paneId);
    let session: Session;
    try {
      // @call terminal.start-session Start the PTY on the host, in the shell picked for it
      session = await startSession({
        paneId,
        opts,
        cwd,
        host,
        // @call terminal.pick-shell Pick the shell to run
        shell: pickShell(host, this.config.shell()),
        coalesce: this.coalesce,
        now: this.deps.now,
        register: (registered) => this.sessions.set(paneId, registered),
        onData: (proc, bytes) => {
          const live = this.sessions.get(paneId);
          if (!live || live.exited || live.proc !== proc) return;
          // @call terminal.handle-data Filter and route what the shell printed
          this.handleData(paneId, live, bytes);
        },
        onExit: (proc, exitCode) => {
          // @call terminal.finish-session End the session when the process exits
          void this.finishSession(paneId, exitCode, proc);
        },
        emitOutput: (target, data) => this.emitOutput(target, data),
      });
    } catch (error) {
      this.sessions.delete(paneId);
      this.emitExitWithoutSession(paneId);
      throw error;
    }
    this.events.emit("started", { paneId });
    // @call terminal.record-start Persist the session
    await this.recordStart(session);
    return describe(session);
  }

  // @unit terminal.find-host Find the host a terminal asks to run on
  // A start that names no host runs on this machine.
  private findHost(opts: TerminalStartOptions): Promise<Host> {
    return this.deps.hostFor(opts.host ?? LOCAL_HOST_ID);
  }

  // @unit terminal.record-start Persist a started PTY session
  private async recordStart(session: Session): Promise<void> {
    await this.db
      .insertInto("terminal_sessions")
      .values({
        id: session.sessionId,
        pane_id: session.paneId,
        pid: session.pid,
        cwd: session.cwd,
        argv: JSON.stringify(session.argv),
        started_at: session.startedAt,
        ended_at: null,
        exit_code: null,
      })
      .execute()
      .catch(() => {});
  }

  // @unit terminal.emit-exit-without-session Emit exit without a live session
  private emitExitWithoutSession(paneId: string): void {
    void this.db
      .updateTable("terminal_sessions")
      .set({ ended_at: this.deps.now(), exit_code: null })
      .where("pane_id", "=", paneId)
      .where("ended_at", "is", null)
      .execute()
      .catch(() => {});
    this.events.emit("exit", { paneId, exitCode: null });
  }

  // @unit terminal.restart-shared Restart a PTY, sharing one in-flight restart per pane
  async restart(paneId: string, opts: TerminalStartOptions): Promise<TerminalSessionInfo> {
    const inflight = this.restarts.get(paneId);
    if (inflight) return inflight;
    // @call terminal.restart Run the restart once
    const restart = this.runRestart(paneId, opts);
    this.restarts.set(paneId, restart);
    const settle = (): void => {
      if (this.restarts.get(paneId) === restart) this.restarts.delete(paneId);
    };
    void restart.then(settle, settle);
    return restart;
  }

  // @unit terminal.restart Restart a PTY session
  private async runRestart(
    paneId: string,
    opts: TerminalStartOptions,
  ): Promise<TerminalSessionInfo> {
    // @call terminal.find-host Reach the host first, so one that is gone keeps the session running
    const host = await this.findHost(opts);
    // @call terminal.require-cwd Validate there, so a bad directory keeps the session running
    await requireCwd(host, paneId, opts.cwd);
    if (this.isRunning(paneId)) {
      // @call terminal.kill Kill old session
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          this.restartWaiters.delete(paneId);
          resolve();
        }, 3000);
        this.restartWaiters.set(paneId, () => {
          clearTimeout(timer);
          this.restartWaiters.delete(paneId);
          resolve();
        });
        this.kill(paneId);
      });
    }
    // @call terminal.start Start new session
    return this.start(paneId, opts);
  }

  // @unit terminal.write Write terminal input
  write(paneId: string, data: string): void {
    const session = this.sessions.get(paneId);
    if (session && !session.exited) session.terminal.write(data);
  }

  // @unit terminal.resize Resize the PTY
  resize(paneId: string, cols: number, rows: number): void {
    const session = this.sessions.get(paneId);
    if (!session || session.exited || cols <= 0 || rows <= 0) return;
    session.cols = cols;
    session.rows = rows;
    session.terminal.resize(cols, rows);
  }

  // @unit terminal.kill Kill a PTY session
  kill(paneId: string): void {
    const session = this.sessions.get(paneId);
    if (!session || session.exited) return;
    session.proc.kill();
    try {
      session.terminal.close();
    } catch {}
  }

  // @unit terminal.forget Kill a PTY and drop its persisted history
  // Called by the pane-lifecycle hook before the pane row is deleted.
  async forget(paneId: string): Promise<void> {
    // @call terminal.kill Kill the PTY
    this.kill(paneId);
    this.sessions.delete(paneId);
    await this.db
      .deleteFrom("terminal_sessions")
      .where("pane_id", "=", paneId)
      .execute()
      .catch(() => {});
  }

  // @unit terminal.close-all Close every PTY session
  // Waits until a host that is somewhere else has been told, so a process that is
  // shutting down does not leave its shells running there.
  async closeAll(): Promise<void> {
    const told: unknown[] = [];
    for (const [paneId, session] of this.sessions) {
      this.sessions.delete(paneId);
      session.output?.dispose();
      try {
        told.push(session.proc.kill(), session.terminal.close());
      } catch {}
    }
    await Promise.allSettled(told);
  }
}
