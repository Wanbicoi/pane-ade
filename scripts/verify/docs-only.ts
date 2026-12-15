/**
 * Lets `verify` skip the test step when the working tree differs from a tree that
 * already passed only in docs: Markdown files no test reads. A test that names a
 * doc's path (a skill whose text a test compares) makes that doc count as code.
 */
import { runCaptured } from "../lib/process.ts";
import { envWithoutGitHook } from "./clean-env.ts";
import { recentPasses, type VerifyMode } from "./pass-cache.ts";

/** How many recent passes to compare against; passes from other worktrees share the cache. */
const RECENT = 20;

/** True when there is a change and every changed path is Markdown. */
export function allMarkdown(changed: readonly string[]): boolean {
  return changed.length > 0 && changed.every((path) => path.endsWith(".md"));
}

async function git(args: readonly string[], cwd: string): Promise<{ ok: boolean; stdout: string }> {
  const { ok, stdout } = await runCaptured(["git", ...args], { env: envWithoutGitHook(), cwd });
  return { ok, stdout: stdout.trim() };
}

async function changedBetween(
  from: string,
  to: string,
  cwd: string,
): Promise<string[] | undefined> {
  const { ok, stdout } = await git(["diff", "--name-only", from, to], cwd);
  // A pruned tree object cannot be compared; it simply does not count.
  if (!ok) return undefined;
  return stdout === "" ? [] : stdout.split("\n");
}

async function testsName(path: string, cwd: string): Promise<boolean> {
  const { stdout } = await git(
    ["grep", "--untracked", "-l", "-F", path, "--", "*.test.ts", "*.test.tsx"],
    cwd,
  );
  return stdout !== "";
}

/** A recent tree that passed `mode` and differs from `tree` only in docs, or undefined. */
export async function docsOnlySincePass(
  tree: string,
  mode: VerifyMode,
  cwd: string = process.cwd(),
): Promise<string | undefined> {
  // Sequential on purpose: the newest matching pass wins and the search stops at the first match.
  for (const passed of await recentPasses(mode, RECENT, cwd)) {
    const changed = await changedBetween(passed, tree, cwd);
    if (changed === undefined || !allMarkdown(changed)) continue;
    const named = await Promise.all(changed.map((path) => testsName(path, cwd)));
    if (!named.includes(true)) return passed;
  }
  return undefined;
}
