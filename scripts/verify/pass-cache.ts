/**
 * Remembers which working tree already passed the gate, so a queued run (or the
 * pre-commit hook after a manual `bun run verify`) exits at once when nothing
 * changed. The key is the hash of the working tree as `git add -A` would stage
 * it: staged, unstaged and untracked files all count. Ignored files do not, so
 * a gitignored generated file edited by hand is not seen; `VERIFY_NO_CACHE=1` forces a run.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCaptured } from "../lib/process.ts";
import { envWithoutGitHook } from "./clean-env.ts";

/** What a pass covers: `full` includes `default`, which includes `commit`. */
export type VerifyMode = "commit" | "default" | "full";

const RANK: Record<VerifyMode, number> = { commit: 0, default: 1, full: 2 };

/** A pass of `passed` vouches for a run of `wanted` when it is at least as thorough. */
/** @public */
export function covers(passed: VerifyMode, wanted: VerifyMode): boolean {
  return RANK[passed] >= RANK[wanted];
}

function isMode(value: string): value is VerifyMode {
  return value === "commit" || value === "default" || value === "full";
}

async function git(
  args: readonly string[],
  env: Record<string, string | undefined>,
  cwd: string,
): Promise<string> {
  const { ok, stdout, stderr } = await runCaptured(["git", ...args], { env, cwd });
  if (!ok) throw new Error(`git ${args.join(" ")}: ${stderr.trim()}`);
  return stdout.trim();
}

/** The hash of the working tree in `cwd`, computed in a scratch index so the real one is untouched. */
export async function workingTreeHash(cwd: string = process.cwd()): Promise<string> {
  const scratch = mkdtempSync(join(tmpdir(), "pane-ade-tree-"));
  try {
    const env = { ...envWithoutGitHook(), GIT_INDEX_FILE: join(scratch, "index") };
    const head = await runCaptured(["git", "rev-parse", "-q", "--verify", "HEAD"], { env, cwd });
    // Seed from HEAD so deletions are seen; an unborn branch starts empty.
    if (head.ok) await git(["read-tree", "HEAD"], env, cwd);
    await git(["add", "-A"], env, cwd);
    return await git(["write-tree"], env, cwd);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

async function cacheDir(cwd: string): Promise<string> {
  const common = await git(
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    envWithoutGitHook(),
    cwd,
  );
  return join(common, "verify-pass");
}

/** The most thorough mode that passed for this tree, or undefined. */
async function passedMode(tree: string, cwd: string): Promise<VerifyMode | undefined> {
  const file = join(await cacheDir(cwd), tree);
  if (!existsSync(file)) return undefined;
  const mode = readFileSync(file, "utf8").trim();
  return isMode(mode) ? mode : undefined;
}

export async function isCovered(tree: string, wanted: VerifyMode): Promise<boolean> {
  const passed = await passedMode(tree, process.cwd());
  return passed !== undefined && covers(passed, wanted);
}

/** The trees that passed a run at least as thorough as `wanted`, newest first, at most `limit`. */
export async function recentPasses(
  wanted: VerifyMode,
  limit: number,
  cwd: string = process.cwd(),
): Promise<string[]> {
  const dir = await cacheDir(cwd);
  if (!existsSync(dir)) return [];
  const entries: { tree: string; at: number }[] = [];
  for (const tree of readdirSync(dir)) {
    const file = join(dir, tree);
    const stat = statSync(file, { throwIfNoEntry: false });
    const mode = stat === undefined ? "" : readFileSync(file, "utf8").trim();
    if (stat !== undefined && isMode(mode) && covers(mode, wanted))
      entries.push({ tree, at: stat.mtimeMs });
  }
  return entries
    .sort((a, b) => b.at - a.at)
    .slice(0, limit)
    .map((entry) => entry.tree);
}

/** Entries older than this are dropped, so the folder stays small. */
const KEEP_MS = 14 * 24 * 3600 * 1000;

function pruneOld(dir: string): void {
  for (const file of readdirSync(dir)) {
    const stat = statSync(join(dir, file), { throwIfNoEntry: false });
    if (stat !== undefined && Date.now() - stat.mtimeMs > KEEP_MS)
      rmSync(join(dir, file), { force: true });
  }
}

/** Record a pass; never downgrades a more thorough one already on file. */
export async function recordPass(
  tree: string,
  mode: VerifyMode,
  cwd: string = process.cwd(),
): Promise<void> {
  const dir = await cacheDir(cwd);
  mkdirSync(dir, { recursive: true });
  const existing = await passedMode(tree, cwd);
  if (existing !== undefined && covers(existing, mode)) return;
  writeFileSync(join(dir, tree), mode);
  pruneOld(dir);
}
