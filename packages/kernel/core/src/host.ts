/*
 * NOTE: The machine and identity a workspace runs as: this server, another local
 * user, or an SSH machine. A pane asks its workspace's host for files and
 * processes and never names `node:fs` or `spawn` itself, so a workspace on
 * another machine needs no change in any pane.
 *
 * An error from a host carries the Node `code` (`ENOENT`, `EACCES`, ...) of
 * the failure on that machine, so a caller tells "missing" from "permission"
 * the same way on every host.
 */

/** The name a workspace gives its host. `local` is this server's own user. */
export type HostId = string;

export const LOCAL_HOST_ID: HostId = "local";

export interface HostDirEntry {
  readonly name: string;
  readonly isDirectory: boolean;
  readonly isFile: boolean;
  readonly isSymlink: boolean;
}

export interface HostStat {
  readonly size: number;
  readonly mtimeMs: number;
  readonly isDirectory: boolean;
  readonly isFile: boolean;
  readonly isSymlink: boolean;
}

export interface HostWatchOptions {
  /**
   * An entry of the watched directory changed: its name, or null when the host cannot say which.
   * Bursts are not coalesced; that is the caller's to do.
   */
  readonly onChange: (name: string | null) => void;
  /**
   * The watch ended by itself (the directory was removed, the connection to the host was lost):
   * called once, with the reason, and no `onChange` follows. A watch the caller closed ends silently.
   */
  readonly onEnd?: (reason: Error) => void;
}

export interface HostWatch {
  /**
   * Stops the watch. A watch on another machine returns a promise that settles once the host
   * has been told; it never rejects, a watch that already ended is not news.
   */
  close(): void | Promise<void>;
}

/** The files of one host. Paths are absolute paths on that host. */
export interface HostFs {
  readdir(path: string): Promise<readonly HostDirEntry[]>;
  stat(path: string): Promise<HostStat>;
  lstat(path: string): Promise<HostStat>;
  /** The canonical path, with every symlink resolved. Rejects when the path does not exist. */
  realpath(path: string): Promise<string>;
  readFile(path: string): Promise<Uint8Array>;
  /** Moves `from` to `to`, replacing a file there, in one step: a reader sees the old file or the new one, never half. */
  rename(from: string, to: string): Promise<void>;
  /**
   * The file as a Blob a response can serve. The local host reads it on demand, so
   * a ranged request (video seeking) works; a host on another machine has the bytes
   * already, so it serves the whole file.
   */
  blob(path: string): Promise<Blob>;
  writeFile(path: string, data: Uint8Array | string): Promise<void>;
  /** Creates a directory; with `recursive` its missing parents too, and one that exists is not an error. */
  mkdir(path: string, options?: { readonly recursive?: boolean }): Promise<void>;
  /**
   * Watches one directory (not its subdirectories) for entries that appear, change or go.
   * Rejects, with the Node `code` of the failure there, when the directory cannot be watched:
   * it does not exist, it is not readable, or the host has no way to watch. A host never
   * watches silently without delivering: a directory it accepted, it reports on.
   */
  watch(path: string, options: HostWatchOptions): Promise<HostWatch>;
}

export interface HostCommandResult {
  readonly stdout: string;
  readonly stderr: string;
  /** The exit code, or null when the command was killed (a timeout). */
  readonly exitCode: number | null;
}

export interface HostRunOptions {
  readonly cwd?: string;
  /** Entries added to the host's base environment (the user's own, see `Host.shell`); the base is kept. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly timeoutMs?: number;
  /**
   * The most the command may print, standard output and error together. A command that
   * prints more is stopped and the call rejects with the Node `code` `ENOBUFS`, so a
   * runaway command cannot fill this process's memory. Without it the output is not capped.
   */
  readonly maxOutputBytes?: number;
  /**
   * Stops the command when it fires; the result then has no exit code. Honored by a host on
   * this machine and by the connection that serves a host (it fires when the connection ends);
   * a call made over a wire does not carry it, so there it only ends with `timeoutMs`.
   */
  readonly signal?: AbortSignal;
}

/**
 * The `signal` of a process whose host connection was lost: nobody can tell how it ended,
 * and it may still be running there until the host stops it.
 */
export const HOST_CONNECTION_LOST = "host connection lost";

/**
 * How a started process ended: its exit code, or the signal that stopped it. When the
 * connection to its host was lost the code is null and the signal is `HOST_CONNECTION_LOST`.
 */
export interface HostProcessExit {
  readonly code: number | null;
  readonly signal: string | null;
}

/**
 * Options for a process that outlives the call that started it. The handlers are
 * given here, not attached later, so output that arrives before the call returns
 * (over a wire it can) is never lost.
 */
export interface HostSpawnOptions {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  /** Entries added to the host's base environment (the user's own, see `Host.shell`); an `undefined` entry removes one. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** A pseudo-terminal of this size; without one the process gets plain stdin, stdout and stderr pipes. */
  readonly pty?: { readonly cols: number; readonly rows: number; readonly name?: string };
  /** The PTY stream, or the standard output of a piped process. */
  readonly onData?: (bytes: Uint8Array) => void;
  /** The standard error of a piped process; a PTY has no separate error stream. */
  readonly onStderr?: (bytes: Uint8Array) => void;
  readonly onExit?: (exit: HostProcessExit) => void;
}

export interface HostProcess {
  /** The id the host's system gave it; unknown when the host cannot tell. */
  readonly pid: number | null;
  /** Input: the PTY's keyboard, or the standard input of a piped process. */
  write(data: Uint8Array | string): void;
  /** Resizes the PTY. A piped process has no size, so this does nothing. */
  resize(cols: number, rows: number): void;
  /**
   * Stops the process. Its exit is still reported. A process on another machine
   * returns a promise that settles once the host has been told, so a caller that is
   * shutting down can wait for it; it never rejects, a process already gone is not news.
   */
  kill(): void | Promise<void>;
  /** Closes the PTY, or the standard input of a piped process so it sees the end. Settles like `kill`. */
  close(): void | Promise<void>;
}

export interface HostExec {
  /** Runs `command` with `args`, never through a shell, and waits for it to finish. */
  run(
    command: string,
    args: readonly string[],
    options?: HostRunOptions,
  ): Promise<HostCommandResult>;
  /** Starts `command` with `args`, never through a shell, and leaves it running. */
  spawn(options: HostSpawnOptions): Promise<HostProcess>;
}

/**
 * One host: its name, its home directory, the user's shell, its files and its processes.
 * A process a host starts begins from that user's own environment (what their login shell
 * sets up: PATH, tool managers, variables), so a program they can run in a terminal there
 * is found by a pane too.
 */
export interface Host {
  readonly id: HostId;
  /** The home directory of the user the host runs as: what a leading `~` means on this host. */
  readonly home: string;
  /** The login shell of the user the host runs as, as a path on that host. */
  readonly shell: string;
  readonly fs: HostFs;
  readonly exec: HostExec;
  /**
   * The path on this host of the helper that serves it: the program a pane runs again with a command
   * of its own (`<helper> <command>`). Null on this machine's host, which has no helper.
   */
  readonly helper: string | null;
  /**
   * The path on this host of the ripgrep search runs there: the one the helper carries and unpacked once under the
   * cache folder. Null on this machine's host (the server's own ripgrep runs there), and on a helper that has none.
   */
  readonly ripgrep: string | null;
}

/**
 * NOTE: Where pane-ade keeps its own files on a host, under the user's home: the helper copied
 * there, and the files a search leaves for ripgrep. One name, so no one spells it twice.
 */
export const HOST_CACHE_DIR = ".cache/pane-ade";

export const HOST_STDERR_KEPT = 2000;

// @unit core.expand-home Expand a leading `~` to a host's home directory
// A `~` means the home of the user the host runs as, which is not this server's
// when the workspace is on another host.
export function expandHome(path: string, home: string): string {
  if (path === "~") return home;
  return path.startsWith("~/") ? `${home}/${path.slice(2)}` : path;
}

export interface HostLookup {
  /**
   * The host with this name, or null when none is configured. A host on another
   * machine is reached on demand, so this may take a moment, and it rejects with the
   * reason when the machine cannot be reached.
   */
  get(id: HostId): Promise<Host | null>;
}
