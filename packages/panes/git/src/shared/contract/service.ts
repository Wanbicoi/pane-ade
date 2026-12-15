import type { FileDiff, FilePatch, GitChanges, GitSyncStatus } from "./types.ts";

/** What a patch is read with. */
export interface PatchOptions {
  /** A git revision range (`A`, `A..B` or `A...B`); without one, HEAD against the working tree. */
  range?: string;
  /** Treat lines that differ only in whitespace as unchanged, like `git diff -w`. */
  ignoreWhitespace?: boolean;
  /** Resolve the range again instead of reusing what an earlier call resolved a moment ago. */
  fresh?: boolean;
}

/**
 * What git offers other panes. Declared in the git pane's shared port,
 * the published contract: consumers import this shape, receive an instance
 * through the service bag.
 *
 * Every call names the host the repository is on (`local` is this server's own
 * machine) and the workspace root on it, and git runs there.
 *
 * `range` is a git revision range (`A`, `A..B` or `A...B`). Without one the
 * operations compare HEAD with the working tree. A bare `A` compares `A` with
 * the working tree, and the two-ended forms compare two commits.
 */
export interface GitService {
  listChanges(
    hostId: string,
    workspaceRoot: string,
    max: number,
    range?: string,
  ): Promise<GitChanges>;
  readFileDiff(
    hostId: string,
    workspaceRoot: string,
    absolutePath: string,
    range?: string,
  ): Promise<FileDiff>;
  /**
   * One file's changes as a unified diff, for a view that shows the changed hunks
   * and not the whole file. An untracked file reads as all added.
   */
  readFilePatch(
    hostId: string,
    workspaceRoot: string,
    absolutePath: string,
    options: PatchOptions,
  ): Promise<FilePatch>;
  /** The diff of two files on the host, `basePath` against `currentPath`; neither needs a repository. */
  compareFiles(hostId: string, basePath: string, currentPath: string): Promise<FileDiff>;
  /**
   * The checked-out branch and how it diverges from its upstream.
   * With `fetch`, runs `git fetch` first, at most once per minute per
   * repository; without it the refs already on disk are read.
   */
  fetchStatus(
    hostId: string,
    workspaceRoot: string,
    options: { fetch: boolean },
  ): Promise<GitSyncStatus>;
}
