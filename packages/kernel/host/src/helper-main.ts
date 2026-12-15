import { createLocalHost } from "@pane-ade/core/local-host";
import { readLines, serveHostOverLines } from "./lines.ts";
import {
  captureLoginEnvironment,
  PRINT_ENVIRONMENT_VARIABLE,
  printEnvironment,
} from "./login-environment.ts";

/*
 * NOTE: The helper that runs on a host. It serves that machine's own files and
 * processes to whoever started it, one JSON message per line over its standard
 * input and output, and stops when its input ends or it is told to stop. Nothing
 * else may write to standard output: it is the protocol.
 */
/** Resolves on the first signal that means "the caller is gone": a hangup, a terminate or an interrupt. */
function onStopSignal(): Promise<void> {
  return new Promise((resolve) => {
    for (const signal of ["SIGHUP", "SIGTERM", "SIGINT"] as const) process.once(signal, resolve);
  });
}

/**
 * NOTE: The id of this build. `bun run build:host` compiles it in (`--define` of this exact
 * expression), so a helper is named by what it contains; a helper run from source is given
 * one by whoever starts it.
 */
function helperId(): string {
  const id = process.env.PANE_ADE_HELPER_ID;
  if (!id) throw new Error("this helper has no build id: build it with `bun run build:host`");
  return id;
}

/**
 * NOTE: The user's login environment, asked of their login shell by running this same program
 * through it. Done once, before the first call is served, so no call waits on it later.
 */
function loginEnvironment() {
  const shell = process.env.SHELL || createLocalHost().shell;
  return captureLoginEnvironment(shell, [process.execPath, ...process.argv.slice(1)]);
}

/** What a helper program may bring along. */
interface HelperOptions {
  /** Unpacks the ripgrep the program carries and returns its path on this machine, once. */
  unpackRipgrep?: () => Promise<string>;
}

/** The unpacked ripgrep's path, or why there is none. Search on this host runs it, so a failure is told, not hidden. */
async function ripgrepOf(
  unpack: HelperOptions["unpackRipgrep"],
): Promise<{ path: string | null; failure?: string }> {
  if (!unpack) return { path: null };
  try {
    return { path: await unpack() };
  } catch (error) {
    return { path: null, failure: error instanceof Error ? error.message : String(error) };
  }
}

/** @public Run as the helper's own program, never imported. */
export async function main(options: HelperOptions = {}): Promise<void> {
  // Asked by the helper's own start (see `loginEnvironment`): print the environment and stop.
  if (process.env[PRINT_ENVIRONMENT_VARIABLE] === "1") {
    printEnvironment((text) => void process.stdout.write(text));
    return;
  }
  const write = (line: string): void => void process.stdout.write(`${line}\n`);
  const login = await loginEnvironment();
  const ripgrep = await ripgrepOf(options.unpackRipgrep);
  await serveHostOverLines(
    {
      ...createLocalHost(login.captured ? { environment: login.env } : {}),
      helper: process.execPath,
      ripgrep: ripgrep.path,
    },
    {
      id: helperId(),
      ...(ripgrep.failure === undefined ? {} : { ripgrepFailure: ripgrep.failure }),
      environment: login.captured ? { captured: true } : { captured: false, reason: login.reason },
    },
    readLines(Bun.stdin.stream()),
    write,
    { stop: onStopSignal() },
  );
}

if (import.meta.main) {
  await main();
  process.exit(0);
}
