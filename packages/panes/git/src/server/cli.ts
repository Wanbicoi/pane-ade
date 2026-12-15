import { type Host, PaneAdeError } from "@pane-ade/sdk";

interface GitRun {
  code: number;
  stdout: string;
  stderr: string;
}

/*
 * NOTE: Git runs with hooks disabled, the `ext::` transport refused and no terminal
 * prompts: a fetch must never execute repository content or wait on a tty.
 */
/** NOTE: The most one git command may print; a larger answer is an error, not a truncated one. */
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;

const BASE_ARGS = ["-c", "protocol.ext.allow=never", "-c", "core.hooksPath=/dev/null"];

// @unit git.run-command Run the git binary on a host in a directory
// A missing binary or a timeout is not git's answer, so it throws; every exit
// code git itself produced is returned for the caller to read. The command
// runs on the host the workspace is bound to, never on this machine by default.
export async function runGit(
  host: Host,
  workdir: string,
  args: readonly string[],
  timeoutMs: number,
): Promise<GitRun> {
  let result: Awaited<ReturnType<Host["exec"]["run"]>>;
  try {
    result = await host.exec.run("git", ["-C", workdir, ...BASE_ARGS, ...args], {
      env: { GIT_TERMINAL_PROMPT: "0" },
      timeoutMs,
      maxOutputBytes: MAX_OUTPUT_BYTES,
    });
  } catch (error) {
    throw Object.assign(new PaneAdeError("git could not be run"), { cause: error });
  }
  if (result.exitCode === null) {
    throw new PaneAdeError(`git did not finish within ${Math.round(timeoutMs / 1000)}s`);
  }
  return { code: result.exitCode, stdout: result.stdout, stderr: result.stderr };
}
