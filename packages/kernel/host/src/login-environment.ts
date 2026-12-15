/*
 * NOTE: The environment a user has in a terminal on their machine: what their login shell
 * sets up (PATH, tool managers, their variables). A helper started over `ssh` runs in
 * the bare environment `ssh` gives a command, so it asks the user's login shell for the
 * real one, once, and every process it serves starts from that.
 *
 * The shell is asked to run the helper's own program in a mode that prints its
 * environment, instead of running `env`: `env -0` is not on every system, and a value
 * with a newline would break a line format. The shell's startup files may print too
 * (a banner, an `echo`), so the environment is read between two markers.
 */
import { LOGIN_ENVIRONMENT_TIMEOUT_MS, PIPE_GRACE_MS } from "./limits.ts";

/** Set in the environment of the program the login shell runs, to make it print its environment. */
export const PRINT_ENVIRONMENT_VARIABLE = "PANE_ADE_PRINT_ENVIRONMENT";

const START = "\u0001pane-ade-environment\u0001";
const END = "\u0002pane-ade-environment\u0002";

/** The login environment, or why it could not be had. */
type LoginEnvironment =
  | { readonly captured: true; readonly env: Record<string, string> }
  | { readonly captured: false; readonly reason: string };

export function printEnvironment(write: (text: string) => void): void {
  const env = { ...process.env };
  delete env[PRINT_ENVIRONMENT_VARIABLE];
  write(`${START}${JSON.stringify(env)}${END}`);
}

/** NOTE: Hands a stream's text on as it arrives, so a reader that must stop early keeps what came. */
async function collect(stream: ReadableStream<Uint8Array>, append: (text: string) => void) {
  const decoder = new TextDecoder();
  for await (const chunk of stream) append(decoder.decode(chunk, { stream: true }));
}

function singleQuoted(text: string): string {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}

function parsePrinted(output: string): Record<string, string> | null {
  const start = output.lastIndexOf(START);
  const end = output.lastIndexOf(END);
  if (start === -1 || end < start) return null;
  try {
    const parsed: unknown = JSON.parse(output.slice(start + START.length, end));
    if (typeof parsed !== "object" || parsed === null) return null;
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string") env[key] = value;
    }
    return env;
  } catch {
    return null;
  }
}

// @unit host.capture-login-environment Ask the user's login shell for the environment a terminal gets
// Runs `program` (the helper's own program) through `shell -l -c`, as a login shell runs
// its command, with the program told to print its environment. A shell that fails, is too
// slow or prints nothing usable is a failure with its reason, never an exception: the host
// still works, with the environment it was started with, and the caller says so.
export async function captureLoginEnvironment(
  shell: string,
  program: readonly string[],
  options: {
    timeoutMs?: number;
    env?: Readonly<Record<string, string | undefined>>;
    platform?: NodeJS.Platform;
  } = {},
): Promise<LoginEnvironment> {
  const timeoutMs = options.timeoutMs ?? LOGIN_ENVIRONMENT_TIMEOUT_MS;
  const base: Record<string, string | undefined> = options.env ?? process.env;
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(base)) {
    if (value !== undefined) env[key] = value;
  }
  // Windows has no login shell: the process environment is what a terminal gets.
  if ((options.platform ?? process.platform) === "win32") return { captured: true, env };
  env[PRINT_ENVIRONMENT_VARIABLE] = "1";
  const command = `exec ${program.map(singleQuoted).join(" ")}`;
  try {
    const child = Bun.spawn({
      cmd: [shell, "-l", "-c", command],
      env,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      timeout: timeoutMs,
    });
    let stdout = "";
    let stderr = "";
    const reading = Promise.all([
      collect(child.stdout, (text) => {
        stdout += text;
      }),
      collect(child.stderr, (text) => {
        stderr += text;
      }),
    ]);
    await child.exited;
    // NOTE: A program the shell started (a daemon a profile launched) can keep the pipes open after
    // the shell is gone; what has been printed by then is all there will be.
    await Promise.race([reading, Bun.sleep(PIPE_GRACE_MS)]);
    if (child.signalCode !== null) {
      return {
        captured: false,
        reason: `the login shell ${shell} did not answer within ${timeoutMs} ms`,
      };
    }
    const printed = parsePrinted(stdout);
    if (printed) return { captured: true, env: printed };
    const detail = stderr.trim().split("\n").at(-1)?.trim();
    return {
      captured: false,
      reason: `the login shell ${shell} did not print its environment (exit ${child.exitCode})${detail ? `: ${detail}` : ""}`,
    };
  } catch (error) {
    return {
      captured: false,
      reason: `the login shell ${shell} could not be run: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
