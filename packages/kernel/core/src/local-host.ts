import { type Stats, watch } from "node:fs";
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  stat,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { normalize } from "pathe";
import {
  type Host,
  type HostCommandResult,
  type HostFs,
  type HostProcess,
  type HostRunOptions,
  type HostSpawnOptions,
  type HostStat,
  LOCAL_HOST_ID,
} from "./host.ts";

function toHostStat(info: Stats): HostStat {
  return {
    size: info.size,
    mtimeMs: info.mtimeMs,
    isDirectory: info.isDirectory(),
    isFile: info.isFile(),
    isSymlink: info.isSymbolicLink(),
  };
}

/**
 * NOTE: The shell of a host whose user names none (no `SHELL`). The one place this is decided: a
 * terminal or a task never picks a shell of its own for a host.
 */
const FALLBACK_SHELL = "/bin/sh";

type EnvironmentMap = Readonly<Record<string, string | undefined>>;

/**
 * The shell when `SHELL` is unset. Windows never sets it: PowerShell when it is on the `PATH`,
 * else the command interpreter (`ComSpec`).
 */
export function fallbackShell(
  platform: NodeJS.Platform,
  env: EnvironmentMap,
  which: (program: string, env: EnvironmentMap) => string | null = (program, searchEnv) =>
    Bun.which(program, { PATH: searchEnv.PATH ?? searchEnv.Path }),
): string {
  if (platform !== "win32") return FALLBACK_SHELL;
  return which("pwsh", env) ?? which("powershell", env) ?? (env.ComSpec || "cmd.exe");
}

interface LocalHostOptions {
  /**
   * The environment every process starts from. Without it, the environment of this process
   * as it is when the process starts. A helper on another machine is given the user's login
   * environment, because the one it was started with is only what `ssh` hands a command.
   */
  readonly environment?: Readonly<Record<string, string>>;
}

function commandEnvironment(
  base: Readonly<Record<string, string | undefined>>,
  extra: Readonly<Record<string, string | undefined>> | undefined,
): Record<string, string> {
  const merged: Record<string, string | undefined> = { ...base, ...extra };
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(merged)) {
    if (value !== undefined) env[key] = value;
  }
  return env;
}

const localFs: HostFs = {
  async readdir(path) {
    const entries = await readdir(path, { withFileTypes: true });
    return entries.map((entry) => ({
      name: entry.name,
      isDirectory: entry.isDirectory(),
      isFile: entry.isFile(),
      isSymlink: entry.isSymbolicLink(),
    }));
  },
  async stat(path) {
    return toHostStat(await stat(path));
  },
  async lstat(path) {
    return toHostStat(await lstat(path));
  },
  realpath: async (path) => toWire(await realpath(path)),
  // NOTE: `fs.watch` throws at once for a directory that is missing or unreadable, and the async
  // function makes that a rejection with the Node `code`. The runtime watches with the
  // system's own mechanism (inotify, FSEvents, ReadDirectoryChangesW), so there is no polling.
  async watch(path, options) {
    const watcher = watch(path, { persistent: false }, (_event, name) => options.onChange(name));
    let open = true;
    watcher.on("error", (error) => {
      if (!open) return;
      open = false;
      watcher.close();
      options.onEnd?.(error);
    });
    return {
      close: () => {
        open = false;
        watcher.close();
      },
    };
  },
  async readFile(path) {
    return new Uint8Array(await readFile(path));
  },
  async blob(path) {
    return Bun.file(path);
  },
  writeFile: (path, data) => writeFile(path, data),
  rename: (from, to) => rename(from, to),
  async mkdir(path, options) {
    await mkdir(path, { recursive: options?.recursive === true });
  },
};

class OutputBudget {
  private used = 0;
  private spent = false;

  constructor(
    private readonly max: number | undefined,
    private readonly stop: () => void,
  ) {}

  async read(stream: ReadableStream<Uint8Array>): Promise<string> {
    const decoder = new TextDecoder();
    const reader = stream.getReader();
    let text = "";
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      this.used += chunk.value.byteLength;
      if (this.max !== undefined && this.used > this.max) {
        this.spent = true;
        this.stop();
        await reader.cancel();
        break;
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    return text + decoder.decode();
  }

  assertWithinBudget(): void {
    if (!this.spent) return;
    throw Object.assign(new Error(`command output exceeded ${this.max} bytes`), {
      code: "ENOBUFS",
    });
  }
}

// @unit core.run-local-host Run a command on this machine to completion
// The command is never given to a shell. A command killed by its timeout has
// no exit code, so the caller can tell "ran and failed" from "was stopped".
async function runLocal(
  base: () => Readonly<Record<string, string | undefined>>,
  command: string,
  args: readonly string[],
  options: HostRunOptions = {},
): Promise<HostCommandResult> {
  const child = Bun.spawn({
    cmd: [command, ...args],
    env: commandEnvironment(base(), options.env),
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
    ...(options.timeoutMs === undefined ? {} : { timeout: options.timeoutMs }),
  });
  // NOTE: The caller's signal is listened to here, not handed to Bun, so any AbortSignal works.
  const stop = (): void => void child.kill();
  if (options.signal?.aborted) stop();
  else options.signal?.addEventListener("abort", stop, { once: true });
  try {
    const output = new OutputBudget(options.maxOutputBytes, () => child.kill());
    const [stdout, stderr] = await Promise.all([
      output.read(child.stdout),
      output.read(child.stderr),
    ]);
    await child.exited;
    output.assertWithinBudget();
    return { stdout, stderr, exitCode: child.signalCode === null ? child.exitCode : null };
  } finally {
    options.signal?.removeEventListener("abort", stop);
  }
}

/** The forward-slash form of a path the OS gave; elsewhere a backslash is part of a name. */
const toWire = (path: string): string => (process.platform === "win32" ? normalize(path) : path);

/**
 * The command that ends a process and everything it started, where `kill` alone leaves the
 * children: Windows has no process groups to signal. `undefined` elsewhere, where `kill` is used.
 */
export function treeKillCommand(pid: number, platform: NodeJS.Platform): string[] | undefined {
  return platform === "win32" ? ["taskkill", "/PID", String(pid), "/T", "/F"] : undefined;
}

/** taskkill's exit code for a PID that is no longer running (checked on Windows 11, not localised). */
const TASKKILL_NOT_RUNNING = 128;

function killTree(proc: { readonly pid: number; kill(): void }): void {
  const command = treeKillCommand(proc.pid, process.platform);
  const result = command
    ? Bun.spawnSync({ cmd: command, stdin: "ignore", stdout: "ignore", stderr: "pipe" })
    : undefined;
  proc.kill();
  // The process may end on its own before taskkill runs: that is the outcome a kill asks for.
  // Its exit code is read here, not the process's, because Bun reports an exit only later.
  if (result && !result.success && result.exitCode !== TASKKILL_NOT_RUNNING) {
    throw new Error(
      `taskkill could not end process ${proc.pid} and its children (exit ${result.exitCode}): ${result.stderr.toString().trim()}`,
    );
  }
}

function signalName(signal: number | string | null | undefined): string | null {
  return typeof signal === "string" ? signal : null;
}

async function pump(
  stream: ReadableStream<Uint8Array>,
  onChunk: ((bytes: Uint8Array) => void) | undefined,
): Promise<void> {
  const reader = stream.getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    onChunk?.(next.value);
  }
}

// @unit core.spawn-local-host Start a process on this machine and leave it running
// With a `pty` the process gets a pseudo-terminal and its one output stream; without
// one it gets pipes, and its exit is reported only after both streams are
// read to the end, so no output arrives after "exit".
async function spawnLocal(
  environment: () => Readonly<Record<string, string | undefined>>,
  options: HostSpawnOptions,
): Promise<HostProcess> {
  const base = {
    cmd: [options.command, ...options.args],
    env: commandEnvironment(environment(), options.env),
    ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
  };

  if (options.pty) {
    // NOTE: A process behind a PTY is told what terminal it is on. Without this it keeps the
    // TERM of whatever started the host, and a host reached over ssh without a terminal
    // has `TERM=dumb`, which makes a shell skip its prompt setup.
    const name = options.pty.name ?? "xterm-256color";
    const proc = Bun.spawn({
      ...base,
      env: commandEnvironment(environment(), { TERM: name, ...options.env }),
      terminal: {
        name,
        cols: options.pty.cols,
        rows: options.pty.rows,
        data: (_pty, bytes) => options.onData?.(bytes),
      },
      onExit: (_process, code, signal) => options.onExit?.({ code, signal: signalName(signal) }),
    });
    const pty = proc.terminal;
    if (!pty) {
      proc.kill();
      throw new Error("the host started the process without a PTY");
    }
    return {
      pid: proc.pid,
      write: (data) => void pty.write(data),
      resize: (cols, rows) => pty.resize(cols, rows),
      kill: () => killTree(proc),
      close: () => pty.close(),
    };
  }

  const piped = Bun.spawn({ ...base, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  const drained = Promise.all([
    pump(piped.stdout, options.onData),
    pump(piped.stderr, options.onStderr),
  ]);
  void piped.exited.then(async () => {
    await drained.catch(() => undefined);
    options.onExit?.({ code: piped.exitCode, signal: signalName(piped.signalCode) });
  });
  return {
    pid: piped.pid,
    write: (data) => {
      piped.stdin.write(data);
      piped.stdin.flush();
    },
    resize: () => undefined,
    kill: () => killTree(piped),
    close: () => void piped.stdin.end(),
  };
}

// @unit core.create-local-host Build the host that runs as this server's own user
// This is the one implementation of the host contract: another user or
// machine is the same code run by a helper over a stream.
/** @public Exercised by the tests; the host lookups build it. */
export function createLocalHost(options: LocalHostOptions = {}): Host {
  const environment = (): Readonly<Record<string, string | undefined>> =>
    options.environment ?? process.env;
  return {
    id: LOCAL_HOST_ID,
    home: toWire(homedir()),
    shell: environment().SHELL || fallbackShell(process.platform, environment()),
    helper: null,
    ripgrep: null,
    fs: localFs,
    exec: {
      run: (command, args, runOptions) => runLocal(environment, command, args, runOptions),
      spawn: (spawnOptions) => spawnLocal(environment, spawnOptions),
    },
  };
}
