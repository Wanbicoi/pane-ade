import type { TerminalSessionInfo } from "../shared/contract/index.ts";
import type { OutputCoalescer } from "./coalesce.ts";
import type { Osc7501Filter } from "./osc7501.ts";

export interface SessionProcess {
  pid: number;
  kill(): unknown;
}

export interface SessionTerminal {
  write(data: string | Uint8Array): unknown;
  resize(cols: number, rows: number): unknown;
  close(): unknown;
}

export interface Session {
  paneId: string;
  sessionId: string;
  proc: SessionProcess;
  terminal: SessionTerminal;
  filter: Osc7501Filter;
  decoder: TextDecoder;
  cwd: string;
  argv: string[];
  pid: number;
  cols: number;
  rows: number;
  scrollback: string;
  seq: number;
  output: OutputCoalescer | null;
  startedAt: number;
  /** True once the process ended; the session stays for its scrollback until the pane closes. */
  exited: boolean;
  exitCode: number | null;
}

const SCROLLBACK_LIMIT = 256 * 1024;

// @unit terminal.trim-scrollback Cap stored scrollback without cutting a line or surrogate pair
export function trimScrollback(value: string): string {
  if (value.length <= SCROLLBACK_LIMIT) return value;
  let cut = value.length - SCROLLBACK_LIMIT;
  const newline = value.indexOf("\n", cut);
  if (newline !== -1 && newline - cut < 4096) {
    cut = newline + 1;
  } else if (cut > 0) {
    const code = value.charCodeAt(cut);
    if (code >= 0xdc00 && code <= 0xdfff) cut += 1;
  }
  return value.slice(cut);
}

// @unit terminal.describe-session Describe a session for clients
export function describe(session: Session): TerminalSessionInfo {
  return {
    paneId: session.paneId,
    running: !session.exited,
    pid: session.pid,
    cwd: session.cwd,
    argv: session.argv,
    cols: session.cols,
    rows: session.rows,
    startedAt: session.startedAt,
    exitCode: session.exitCode,
  };
}
