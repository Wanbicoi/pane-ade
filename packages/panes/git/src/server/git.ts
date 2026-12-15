import { errorMessage, type Host, PaneAdeError } from "@pane-ade/sdk";
import { join, relative } from "pathe";
import type {
  FileDiff,
  GitChange,
  GitChangeStatus,
  GitChanges,
  GitSyncStatus,
  LineStats,
} from "../shared/contract/types.ts";
import { runGit } from "./cli.ts";
import { isErrnoError } from "./errors.ts";
import { type ResolvedRange, resolveRange } from "./range.ts";

/** The most one file's content, or one file's patch, may weigh before it is refused. */
export const MAX_DIFF_BYTES = 2 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 30_000;
const STATUS_TIMEOUT_MS = 10_000;
/** NOTE: A working-tree status walks every file, so it may take long in a big repository. */
const WORKTREE_TIMEOUT_MS = 60_000;
const QUICK_TIMEOUT_MS = 10_000;
/** NOTE: A fetch costs the network, so concurrent callers share one at most this often. */
const FETCH_MIN_INTERVAL_MS = 60_000;

export interface OpenRepository {
  host: Host;
  workdir: string;
  gitDir: string;
  prefix: string;
}

function firstLine(text: string): string {
  return text.trim().split("\n")[0]?.trim() ?? "";
}

/**
 * The error for a repository git found but refused to open. It carries git's own
 * reason (a repository owned by another user, a corrupt config, ...) so the user
 * sees why.
 * @public Tested directly; `openRepository` is the caller.
 */
export function openFailure(reason: string): PaneAdeError {
  const message = "git repository could not be opened";
  return new PaneAdeError(reason === "" ? message : `${message}: ${reason}`);
}

// @unit git.repository Resolve the repository that contains a workspace
// One `rev-parse` answers all of it, so the check costs a single round trip on
// a host over the network. Discovery walks up from the workspace, so a pane
// rooted in a subdirectory or in a linked worktree keeps the enclosing work
// tree. Returns null when the workspace is not inside one; a bare repository
// has no working directory to report.
export async function openRepository(
  host: Host,
  workspaceRoot: string,
): Promise<OpenRepository | null> {
  const result = await runGit(
    host,
    workspaceRoot,
    [
      "rev-parse",
      "--is-inside-work-tree",
      "--show-toplevel",
      "--absolute-git-dir",
      "--show-prefix",
    ],
    QUICK_TIMEOUT_MS,
  );
  if (result.code !== 0) {
    if (/not a git repository/i.test(result.stderr)) return null;
    // NOTE: A bare repository, or the inside of a .git folder: git prints "false" and
    // then fails, because there is no work tree to name.
    if (result.stdout.trim() === "false") return null;
    throw openFailure(firstLine(result.stderr).replace(/^fatal:\s*/, ""));
  }
  const [inside, workdir, gitDir, prefix] = result.stdout.split("\n");
  if (inside?.trim() !== "true" || !workdir || !gitDir) return null;
  return {
    host,
    workdir: workdir.trim(),
    gitDir: gitDir.trim(),
    prefix: (prefix ?? "").trim().replace(/\/$/, ""),
  };
}

// @unit git.classify-status Map a porcelain status pair to a workspace change kind
// The two letters are the index side and the working-tree side. The precedence
// mirrors porcelain: conflicts win over deletes, staged deletes over additions,
// and a file that only exists in the working tree is untracked. Rename
// detection stays off, so a rename is reported as an addition plus a delete.
// Ignored files are not changes.
function statusOf(index: string, tree: string): GitChangeStatus | null {
  if (index === "!" && tree === "!") return null;
  if (index === "?" && tree === "?") return "untracked";
  if (index === "U" || tree === "U") return "conflict";
  if ((index === "A" && tree === "A") || (index === "D" && tree === "D")) return "conflict";
  if (index === "D" || tree === "D") return "deleted";
  if (index === "A") return "added";
  return "modified";
}

/**
 * Read `git status --porcelain=v1 -z`: one `XY path` entry per file, NUL-ended,
 * with paths relative to the work tree root and never quoted.
 * @public Tested directly; `workingTreeChanges` is the caller.
 */
export function parseStatus(output: string): GitChange[] {
  const entries = output.split("\0");
  const changes: GitChange[] = [];
  for (let at = 0; at < entries.length; at++) {
    const entry = entries[at];
    if (!entry || entry.length < 4) continue;
    const index = entry[0] ?? " ";
    const tree = entry[1] ?? " ";
    // NOTE: Rename detection is off, but a rename record would name the old path next.
    if (index === "R" || index === "C") at++;
    const status = statusOf(index, tree);
    if (status) changes.push({ path: entry.slice(3), status });
  }
  return changes;
}

/**
 * Read `git diff --name-status -z`: a status letter, then the path, NUL-ended.
 * @public Tested directly; `rangeChanges` is the caller.
 */
export function parseNameStatus(output: string): GitChange[] {
  const tokens = output.split("\0");
  const changes: GitChange[] = [];
  for (let at = 0; at + 1 < tokens.length; at += 2) {
    const letter = tokens[at]?.[0];
    let path = tokens[at + 1];
    if (!letter || !path) continue;
    // NOTE: Rename detection is off, but a rename record would carry two paths.
    if (letter === "R" || letter === "C") {
      at++;
      path = tokens[at + 1];
      if (!path) continue;
    }
    const status: GitChangeStatus =
      letter === "A"
        ? "added"
        : letter === "D"
          ? "deleted"
          : letter === "U"
            ? "conflict"
            : "modified";
    changes.push({ path, status });
  }
  return changes;
}

/**
 * Read `git diff --numstat -z`: `added`, `deleted` and the path, tab-separated and
 * NUL-ended. A binary file counts `-` and is left out.
 * @public Tested directly; `lineStats` is the caller.
 */
export function parseNumstat(output: string): Map<string, LineStats> {
  const counts = new Map<string, LineStats>();
  for (const record of output.split("\0")) {
    const [added, deleted, ...rest] = record.split("\t");
    const path = rest.join("\t");
    if (!path || added === undefined || deleted === undefined) continue;
    if (!/^\d+$/.test(added) || !/^\d+$/.test(deleted)) continue;
    counts.set(path, { added: Number(added), deleted: Number(deleted) });
  }
  return counts;
}

function trimPrefix(path: string, prefix: string): string | null {
  const cleaned = path.replaceAll("\\", "/");
  if (!prefix) return cleaned || null;
  if (!cleaned.startsWith(`${prefix}/`)) return null;
  return cleaned.slice(prefix.length + 1) || null;
}

function inWorkspace(changes: readonly GitChange[], prefix: string): GitChange[] {
  const kept: GitChange[] = [];
  for (const change of changes) {
    const path = trimPrefix(change.path, prefix);
    if (path) kept.push({ ...change, path });
  }
  return kept;
}

// @unit git.line-stats Count the lines each file adds and deletes against the given sides
// One `--numstat` answers for the whole list. A count is a convenience, so a
// failure (an unborn HEAD, say) leaves the files uncounted instead of failing the list.
async function lineStats(
  repo: OpenRepository,
  operands: readonly string[],
): Promise<Map<string, LineStats>> {
  // @call git.run-command Count the changed lines of every file at once
  const result = await runGit(
    repo.host,
    repo.workdir,
    ["diff", "--numstat", "-z", "--no-renames", ...operands, "--"],
    WORKTREE_TIMEOUT_MS,
  );
  const counts = new Map<string, LineStats>();
  if (result.code !== 0) return counts;
  for (const [path, stats] of parseNumstat(result.stdout)) {
    const inside = trimPrefix(path, repo.prefix);
    if (inside) counts.set(inside, stats);
  }
  return counts;
}

function withStats(
  changes: readonly GitChange[],
  counts: ReadonlyMap<string, LineStats>,
): GitChange[] {
  return changes.map((change) => {
    const stats = counts.get(change.path);
    return stats ? { ...change, stats } : change;
  });
}

function finishChanges(changes: GitChange[], max: number): GitChanges {
  const sorted = [...changes].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const truncated = sorted.length > max;
  return { repo: true, changes: truncated ? sorted.slice(0, max) : sorted, truncated };
}

// @unit git.status-changes List the files git status reports, untracked ones included
async function statusChanges(repo: OpenRepository): Promise<GitChange[]> {
  // @call git.run-command Read the working tree's status, untracked folders included
  const result = await runGit(
    repo.host,
    repo.workdir,
    ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames"],
    WORKTREE_TIMEOUT_MS,
  );
  if (result.code !== 0) throw new PaneAdeError("git status failed");
  return inWorkspace(parseStatus(result.stdout), repo.prefix);
}

// @unit git.working-tree-changes List the files the working tree changed against HEAD, with their line counts
async function workingTreeChanges(repo: OpenRepository): Promise<GitChange[]> {
  // @call git.line-stats Count the changed lines beside the status
  const [changes, counts] = await Promise.all([statusChanges(repo), lineStats(repo, ["HEAD"])]);
  return withStats(changes, counts);
}

// @unit git.range-changes List the files that differ between the two sides of a range, with their line counts
async function rangeChanges(repo: OpenRepository, sides: ResolvedRange): Promise<GitChange[]> {
  // NOTE: A single side compares it with the working tree, which leaves untracked files out.
  const operands = sides.head ? [sides.base, sides.head] : [sides.base];
  const [result, counts] = await Promise.all([
    // @call git.run-command List the files that differ between the two sides
    runGit(
      repo.host,
      repo.workdir,
      ["diff", "--name-status", "-z", "--no-renames", ...operands, "--"],
      WORKTREE_TIMEOUT_MS,
    ),
    // @call git.line-stats Count the changed lines beside the file list
    lineStats(repo, operands),
  ]);
  if (result.code !== 0) throw new PaneAdeError("git diff failed");
  const changes = new Map<string, GitChange>();
  for (const change of withStats(
    inWorkspace(parseNameStatus(result.stdout), repo.prefix),
    counts,
  )) {
    changes.set(change.path, change);
  }
  if (!sides.head) {
    // NOTE: A review of the working tree still wants the untracked files.
    for (const change of await statusChanges(repo)) {
      if (change.status === "untracked") changes.set(change.path, change);
    }
  }
  return [...changes.values()];
}

// @unit git.list-changes List the files a workspace has changed against git
// Status runs on the workspace's host and its paths are trimmed back to the
// pane root. With a `range`, the files are those that differ between its two
// sides instead of between HEAD and the working tree. A missing repository is
// reported instead of failing the call.
export async function listChanges(
  host: Host,
  workspaceRoot: string,
  max: number,
  range?: string,
): Promise<GitChanges> {
  const repo = await openRepository(host, workspaceRoot);
  if (!repo) return { repo: false, changes: [], truncated: false };
  try {
    if (range) {
      // @call git.resolve-range Find the commits the range names
      const sides = await resolveRange(host, workspaceRoot, range);
      return finishChanges(await rangeChanges(repo, sides), max);
    }
    return finishChanges(await workingTreeChanges(repo), max);
  } catch (error) {
    if (error instanceof PaneAdeError) throw error;
    throw new PaneAdeError("git status failed");
  }
}

interface FetchRecord {
  at: number;
  pending: Promise<void> | null;
  error: string | null;
}

interface BranchStatus {
  branch: string | null;
  upstream: string | null;
  ahead: number | null;
  behind: number | null;
}

// Reads the `--branch` header of porcelain v2. A detached HEAD reports
// `(detached)`, and a branch with no upstream has no `branch.upstream` or
// `branch.ab` line, so both counts stay null.
function parseBranchStatus(output: string): BranchStatus {
  let branch: string | null = null;
  let upstream: string | null = null;
  let ahead: number | null = null;
  let behind: number | null = null;
  for (const line of output.split("\n")) {
    if (line.startsWith("# branch.head ")) {
      const head = line.slice("# branch.head ".length).trim();
      branch = head === "(detached)" ? null : head;
    } else if (line.startsWith("# branch.upstream ")) {
      upstream = line.slice("# branch.upstream ".length).trim();
    } else if (line.startsWith("# branch.ab ")) {
      const match = /^# branch\.ab \+(\d+) -(\d+)$/.exec(line.trim());
      if (match) {
        ahead = Number(match[1]);
        behind = Number(match[2]);
      }
    }
  }
  return { branch, upstream, ahead, behind };
}

async function fetchHeadTime(host: Host, gitDir: string): Promise<number | null> {
  try {
    return (await host.fs.stat(join(gitDir, "FETCH_HEAD"))).mtimeMs;
  } catch {
    return null;
  }
}

/**
 * Build the branch-status reader. The one-a-minute fetch throttle belongs to
 * this instance, so the service owns it and a test starts from a clean one.
 * @public Composed by the service and exercised by the tests.
 */
export function createFetchStatus(): (
  host: Host,
  workspaceRoot: string,
  options: { fetch: boolean },
) => Promise<GitSyncStatus> {
  const fetchRecords = new Map<string, FetchRecord>();

  const fetchRemote = async (repo: OpenRepository): Promise<string | null> => {
    const key = `${repo.host.id}:${repo.gitDir}`;
    const existing = fetchRecords.get(key);
    if (existing?.pending) {
      await existing.pending;
      return fetchRecords.get(key)?.error ?? null;
    }
    if (existing && Date.now() - existing.at < FETCH_MIN_INTERVAL_MS) return existing.error;

    const record: FetchRecord = { at: Date.now(), pending: null, error: null };
    record.pending = (async () => {
      const result = await runGit(
        repo.host,
        repo.workdir,
        ["fetch", "--quiet", "--no-tags"],
        FETCH_TIMEOUT_MS,
      ).catch((failure: unknown) => ({
        code: 1,
        stdout: "",
        stderr: errorMessage(failure),
      }));
      record.at = Date.now();
      record.error = result.code === 0 ? null : firstLine(result.stderr) || "git fetch failed";
      record.pending = null;
    })();
    fetchRecords.set(key, record);
    await record.pending;
    return record.error;
  };

  // @unit git.fetch-status Fetch the remote and report the branch divergence
  // Discovery reuses the same repository lookup as the change list. Fetching is
  // best-effort: a failure comes back in `error` so the pane can keep showing
  // the refs it already has. Everything after the fetch is one porcelain-v2
  // status, which names the branch, its upstream and the two counts.
  return async (host, workspaceRoot, options) => {
    const repo = await openRepository(host, workspaceRoot);
    if (!repo) {
      return {
        repo: false,
        branch: null,
        upstream: null,
        ahead: null,
        behind: null,
        fetchedAt: null,
        error: null,
      };
    }

    // @call git.run-command Ask whether the repository has a remote to fetch from
    const remotes = await runGit(host, repo.workdir, ["remote"], QUICK_TIMEOUT_MS);
    const hasRemote = remotes.code === 0 && remotes.stdout.trim() !== "";

    // @call git.run-command Fetch the configured remotes
    const error = options.fetch && hasRemote ? await fetchRemote(repo) : null;
    // @call git.run-command Read the branch, its upstream and the divergence
    const result = await runGit(
      host,
      repo.workdir,
      ["status", "--porcelain=v2", "--branch", "--untracked-files=no"],
      STATUS_TIMEOUT_MS,
    );
    if (result.code !== 0) {
      throw new PaneAdeError(
        `git status failed in ${repo.workdir}: ${firstLine(result.stderr) || "no reason given"}`,
      );
    }
    return {
      repo: true,
      ...parseBranchStatus(result.stdout),
      fetchedAt: await fetchHeadTime(host, repo.gitDir),
      error,
    };
  };
}

type ContentResult =
  | { kind: "content"; text: string }
  | { kind: "missing" }
  | { kind: "too-large" };

// @unit git.revision-content Read a file as one revision has it
// Anything git cannot read as a blob there (no such path, a folder, a
// submodule, an unborn HEAD) has no text side.
async function contentInRevision(
  repo: OpenRepository,
  revision: string,
  repoPath: string,
): Promise<ContentResult> {
  const object = `${revision}:${repoPath}`;
  // @call git.run-command Read the blob's size before reading the blob
  const size = await runGit(repo.host, repo.workdir, ["cat-file", "-s", object], QUICK_TIMEOUT_MS);
  if (size.code !== 0) return { kind: "missing" };
  if (Number(size.stdout.trim()) > MAX_DIFF_BYTES) return { kind: "too-large" };
  // @call git.run-command Read the blob
  const blob = await runGit(
    repo.host,
    repo.workdir,
    ["cat-file", "blob", object],
    STATUS_TIMEOUT_MS,
  );
  if (blob.code !== 0) return { kind: "missing" };
  return { kind: "content", text: blob.stdout };
}

export async function contentOnDisk(host: Host, absolutePath: string): Promise<ContentResult> {
  try {
    const info = await host.fs.stat(absolutePath);
    if (info.size > MAX_DIFF_BYTES) return { kind: "too-large" };
    return {
      kind: "content",
      text: new TextDecoder().decode(await host.fs.readFile(absolutePath)),
    };
  } catch (error) {
    if (isErrnoError(error) && error.code === "ENOENT") return { kind: "missing" };
    throw error;
  }
}

export function hasBinaryContent(result: ContentResult): boolean {
  return result.kind === "content" && result.text.includes("\0");
}

// @unit git.repo-path Name a workspace file the way git names it, relative to the repository
// A path outside the workspace is refused, so a caller cannot read past its root.
export function repoPathOf(
  repo: OpenRepository,
  workspaceRoot: string,
  absolutePath: string,
): string {
  const workspacePath = relative(workspaceRoot, absolutePath).replaceAll("\\", "/");
  if (workspacePath === "" || workspacePath === ".." || workspacePath.startsWith("../")) {
    throw new PaneAdeError("path escapes the workspace");
  }
  return repo.prefix ? `${repo.prefix}/${workspacePath}` : workspacePath;
}

// @unit git.file-diff Build the diff of one workspace file between two sides
// The sides are HEAD and the working tree, or those of a revision range.
// Reports new and deleted files as an empty side, and refuses binary
// or oversized files so the client never tries to render raw bytes.
export async function readFileDiff(
  host: Host,
  workspaceRoot: string,
  absolutePath: string,
  range?: string,
): Promise<FileDiff> {
  const repo = await openRepository(host, workspaceRoot);
  if (!repo) throw new PaneAdeError("workspace is not a git repository");

  // @call git.repo-path Name the file the way git does
  const repoPath = repoPathOf(repo, workspaceRoot, absolutePath);

  const sides = range ? await resolveRange(host, workspaceRoot, range) : null;
  const base = await contentInRevision(repo, sides ? sides.base : "HEAD", repoPath);
  const current = sides?.head
    ? await contentInRevision(repo, sides.head, repoPath)
    : await contentOnDisk(host, absolutePath);

  if (base.kind === "too-large" || current.kind === "too-large") {
    return { status: "too-large", base: null, current: null };
  }
  if (hasBinaryContent(base) || hasBinaryContent(current)) {
    return { status: "binary", base: null, current: null };
  }
  return {
    status: "ok",
    base: base.kind === "content" ? base.text : null,
    current: current.kind === "content" ? current.text : null,
  };
}

// @unit git.compare-files Build the diff of two files on disk
// Neither file needs to be in a repository. A missing file is an empty side;
// binary or oversized files are refused like in a revision diff.
export async function compareFiles(
  host: Host,
  basePath: string,
  currentPath: string,
): Promise<FileDiff> {
  const [base, current] = await Promise.all([
    contentOnDisk(host, basePath),
    contentOnDisk(host, currentPath),
  ]);
  if (base.kind === "too-large" || current.kind === "too-large") {
    return { status: "too-large", base: null, current: null };
  }
  if (hasBinaryContent(base) || hasBinaryContent(current)) {
    return { status: "binary", base: null, current: null };
  }
  return {
    status: "ok",
    base: base.kind === "content" ? base.text : null,
    current: current.kind === "content" ? current.text : null,
  };
}
