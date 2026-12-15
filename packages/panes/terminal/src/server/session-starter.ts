import {
  errorMessage,
  type Host,
  type HostProcess,
  isAbsentError,
  LOCAL_HOST_ID,
  newId,
  PaneAdeError,
} from "@pane-ade/sdk";
import type { TerminalStartOptions } from "../shared/contract/index.ts";
import { type CoalesceOptions, OutputCoalescer } from "./coalesce.ts";
import { Osc7501Filter } from "./osc7501.ts";
import type { Session, SessionProcess, SessionTerminal } from "./session.ts";

const TERMINAL_NAME = "xterm-256color";

// @unit terminal.pick-shell Pick the shell: the configured one on this machine, else the host's own
// The configured shell is a path on this machine, so it applies to the local host only;
// any other host runs the shell its user has there.
export function pickShell(host: Host, configShell: string | null): string {
  return host.id === LOCAL_HOST_ID && configShell !== null ? configShell : host.shell;
}

// @unit terminal.pane-environment Name what pane-ade adds to a PTY's environment: truecolor, the pane's markers and overrides
// The host keeps its own environment, which is the point of running there, so only what
// pane-ade adds travels. PANE_ADE=1 tells an agent in the shell it runs inside pane-ade,
// and PANE_ADE_PANE_ID names the pane it occupies. The server's own address
// (`PANE_ADE_HOST`, `PANE_ADE_PORT`) is in the local host's environment, because a pane
// process inherits it; another machine cannot assume it can reach this server, so it has none.
/** @public Tested directly; `startSession` is the caller. */
export function paneEnvironment(
  paneId: string,
  overrides?: Readonly<Record<string, string | undefined>>,
): Record<string, string | undefined> {
  return {
    COLORTERM: "truecolor",
    PANE_ADE: "1",
    PANE_ADE_PANE_ID: paneId,
    ...overrides,
  };
}

// @unit terminal.resolve-command Resolve the file and args a PTY runs
/** @public Tested directly; the manager reaches it through `startSession`. */
export function resolveCommand(
  opts: TerminalStartOptions,
  shell: string,
): { file: string; args: string[]; argv: string[] | null } {
  const argv = opts.argv ?? null;
  return { file: argv?.[0] ?? shell, args: argv?.slice(1) ?? [], argv };
}

// @unit terminal.require-cwd Check that the working directory exists on the host
// There is no fallback to another directory, and none to the server's own: a pane
// without a directory, or with one that is no longer there, is an error the caller sees
// rather than a shell that quietly runs somewhere else. Only a folder that is not there
// is "does not exist"; a host that fails says so itself.
export async function requireCwd(
  host: Host,
  paneId: string,
  cwd: string | undefined,
): Promise<string> {
  if (!cwd) throw new PaneAdeError(`terminal for pane ${paneId} has no cwd`);
  try {
    if ((await host.fs.stat(cwd)).isDirectory) return cwd;
  } catch (error) {
    if (!isAbsentError(error)) throw error;
  }
  throw new PaneAdeError(`terminal cwd does not exist on host ${host.id}: ${cwd}`);
}

interface BuildSessionOptions {
  paneId: string;
  sessionId: string;
  proc: SessionProcess;
  terminal: SessionTerminal;
  cwd: string;
  argv: string[];
  cols: number;
  rows: number;
  now: () => number;
  coalesce: CoalesceOptions | false;
  emitOutput(session: Session, data: string): void;
}

function buildSession(options: BuildSessionOptions): Session {
  const session: Session = {
    paneId: options.paneId,
    sessionId: options.sessionId,
    proc: options.proc,
    terminal: options.terminal,
    filter: new Osc7501Filter(),
    decoder: new TextDecoder("utf-8"),
    cwd: options.cwd,
    argv: options.argv,
    pid: options.proc.pid,
    cols: options.cols,
    rows: options.rows,
    scrollback: "",
    seq: 0,
    output: null,
    startedAt: options.now(),
    exited: false,
    exitCode: null,
  };
  if (options.coalesce) {
    session.output = new OutputCoalescer(
      (data) => options.emitOutput(session, data),
      options.coalesce,
    );
  }
  return session;
}

interface StartSessionOptions {
  paneId: string;
  opts: TerminalStartOptions;
  cwd: string;
  host: Host;
  shell: string;
  coalesce: CoalesceOptions | false;
  now: () => number;
  register(session: Session): void;
  onData(proc: SessionProcess, bytes: Uint8Array): void;
  onExit(proc: SessionProcess, exitCode: number | null): void;
  emitOutput(session: Session, data: string): void;
}

// @unit terminal.start-session Start a PTY on a host and build the session it runs in
// One path for every host, this machine's included. The session is registered before the
// process exists, because over a wire the shell's first output (or its exit, when it dies
// at once) can arrive before the call that started it returns, and must find its session.
// The process and the PTY the session holds are stand-ins that reach the host's process
// once it exists. Persistence and events stay with the manager.
export async function startSession(options: StartSessionOptions): Promise<Session> {
  const { opts } = options;
  // @call terminal.resolve-command Work out the program and arguments to run
  const command = resolveCommand(opts, options.shell);
  const cols = opts.cols ?? 80;
  const rows = opts.rows ?? 24;
  let remote: HostProcess | null = null;
  const proc: SessionProcess = { pid: 0, kill: () => remote?.kill() };
  const terminal: SessionTerminal = {
    write: (data) => remote?.write(data),
    resize: (cols, rows) => remote?.resize(cols, rows),
    close: () => remote?.close(),
  };
  const session = buildSession({
    paneId: options.paneId,
    sessionId: newId("ts"),
    proc,
    terminal,
    cwd: options.cwd,
    argv: command.argv ?? [],
    cols,
    rows,
    now: options.now,
    coalesce: options.coalesce,
    emitOutput: options.emitOutput,
  });
  options.register(session);
  try {
    remote = await options.host.exec.spawn({
      command: command.file,
      args: command.args,
      cwd: options.cwd,
      // @call terminal.pane-environment Name what pane-ade adds to the environment
      env: paneEnvironment(options.paneId, opts.env),
      pty: { cols, rows, name: TERMINAL_NAME },
      onData: (bytes) => options.onData(proc, bytes),
      onExit: (exit) => options.onExit(proc, exit.code),
    });
  } catch (error) {
    throw new PaneAdeError(
      `failed to start a terminal for pane ${options.paneId} on host ${options.host.id}: ${errorMessage(error)}`,
    );
  }
  proc.pid = remote.pid ?? 0;
  session.pid = proc.pid;
  return session;
}
