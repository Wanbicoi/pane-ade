import type { TerminalEvents } from "./events.ts";
import type { TerminalReplay, TerminalSessionInfo } from "./session.ts";
import type { TerminalStartOptions } from "./wire.ts";

/** What the terminal offers other panes: sessions and the signals they emit. */
export interface TerminalService {
  resolveShell(): string | Promise<string>;
  /** True while the process runs. An exited session is not running but still has `info` and `replay`. */
  isRunning(paneId: string): boolean | Promise<boolean>;
  replay(paneId: string): TerminalReplay | null | Promise<TerminalReplay | null>;
  info(paneId: string): TerminalSessionInfo | null | Promise<TerminalSessionInfo | null>;
  list(): TerminalSessionInfo[] | Promise<TerminalSessionInfo[]>;
  start(paneId: string, opts: TerminalStartOptions): Promise<TerminalSessionInfo>;
  restart(paneId: string, opts: TerminalStartOptions): Promise<TerminalSessionInfo>;
  write(paneId: string, data: string): void | Promise<void>;
  resize(paneId: string, cols: number, rows: number): void | Promise<void>;
  kill(paneId: string): void | Promise<void>;
  /** Kill the PTY and drop the session, its scrollback and its persisted history. */
  forget(paneId: string): Promise<void>;
  closeAll(): void | Promise<void>;
  onStart(handler: (event: TerminalEvents["started"]) => void): () => void;
  onOutput(handler: (event: TerminalEvents["output"]) => void): () => void;
  onReport(handler: (event: TerminalEvents["report"]) => void): () => void;
  onPrompt(handler: (event: TerminalEvents["prompt"]) => void): () => void;
  onReset(handler: (event: TerminalEvents["reset"]) => void): () => void;
  onExit(handler: (event: TerminalEvents["exit"]) => void): () => void;
}
