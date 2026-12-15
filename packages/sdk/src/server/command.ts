interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

interface CommandRunOptions {
  cwd?: string;
  /** Entries added to the runner's base environment; the base is kept. */
  env?: Readonly<Record<string, string | undefined>>;
}

/** @public Options for a process that outlives the call that started it. */
export interface CommandSpawnOptions {
  command: string;
  args: readonly string[];
  cwd?: string;
  /** The complete environment for the child; omitted inherits the runtime's. */
  env?: Readonly<Record<string, string | undefined>>;
  stdin?: "pipe" | "ignore" | "inherit";
  stdout?: "pipe" | "ignore" | "inherit";
  stderr?: "pipe" | "ignore" | "inherit";
  terminal?: Bun.TerminalOptions | Bun.Terminal;
  onExit?: (proc: Bun.Subprocess, exitCode: number | null) => void;
}

/*
 * How the kernel starts processes: git and package installs wait for output,
 * a pane child and a pseudo-terminal need a live handle. Server code takes a
 * runner as an argument, so a test asserts the command and environment without
 * spawning anything.
 *
 * @public
 */
export interface CommandRunner {
  run(command: string, args: readonly string[], options?: CommandRunOptions): CommandResult;
  spawn(options: CommandSpawnOptions): Bun.Subprocess;
}

/*
 * The real runner. `run` keeps the process environment and adds the caller's
 * entries, because git and bun need PATH and HOME; `spawn` passes the
 * environment through untouched, because the caller owns what the child sees.
 *
 * @public
 */
export const bunCommandRunner: CommandRunner = {
  run(command, args, options = {}) {
    const result = Bun.spawnSync([command, ...args], {
      ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
      env: { ...process.env, ...options.env },
    });
    return {
      stdout: result.stdout.toString(),
      stderr: result.stderr.toString(),
      exitCode: result.exitCode,
    };
  },

  spawn(options) {
    return Bun.spawn({
      cmd: [options.command, ...options.args],
      ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
      ...(options.env === undefined ? {} : { env: { ...options.env } }),
      ...(options.stdin === undefined ? {} : { stdin: options.stdin }),
      ...(options.stdout === undefined ? {} : { stdout: options.stdout }),
      ...(options.stderr === undefined ? {} : { stderr: options.stderr }),
      ...(options.terminal === undefined ? {} : { terminal: options.terminal }),
      ...(options.onExit === undefined ? {} : { onExit: options.onExit }),
    });
  },
};
