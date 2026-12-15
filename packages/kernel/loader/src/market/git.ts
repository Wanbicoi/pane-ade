import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { CommandRunner } from "@pane-ade/sdk/server";

/*
 * NOTE: Git runs with hooks disabled, the `ext::` transport refused and no terminal
 * prompts, so cloning a hostile repository cannot execute anything locally.
 */
export function git(runner: CommandRunner, args: string[], cwd?: string): string {
  const result = runner.run(
    "git",
    ["-c", "protocol.ext.allow=never", "-c", "core.hooksPath=/dev/null", ...args],
    {
      ...(cwd === undefined ? {} : { cwd }),
      env: { GIT_TERMINAL_PROMPT: "0" },
    },
  );
  if (result.exitCode !== 0) {
    throw new Error(`git ${args[0]} failed: ${result.stderr.trim()}`);
  }
  return result.stdout.trim();
}

export function refuseOptionLike(value: string, what: string): void {
  if (value.startsWith("-")) throw new Error(`${what} must not start with "-": ${value}`);
}

export function normalizeSource(source: string): string {
  const local = resolve(source);
  return !source.includes("://") && !source.includes("@") && existsSync(local) ? local : source;
}

export function cloneShallow(
  runner: CommandRunner,
  repo: string,
  ref: string | null,
  into: string,
): string {
  refuseOptionLike(repo, "repo");
  if (ref) refuseOptionLike(ref, "ref");
  const args = ["clone", "--depth", "1", "--no-tags", "--single-branch"];
  if (ref) args.push("--branch", ref);
  git(runner, [...args, "--", normalizeSource(repo), into]);
  return git(runner, ["rev-parse", "HEAD"], into);
}
