import type { WorkspaceLookup } from "@pane-ade/sdk";
import { isAbsolute, join } from "pathe";
import type { GitService } from "../shared/contract/service.ts";
import type { FileDiff, FilePatch, GitChanges } from "../shared/contract/types.ts";
import type {
  GitListChangesParams,
  GitReadDiffParams,
  GitReadPatchParams,
} from "../shared/params.ts";

export type GitWorkspaceLookup = Pick<WorkspaceLookup, "root" | "resolve" | "host">;

const MAX_REVIEW_CHANGES = 2000;

interface GitMethods {
  readDiff(input: GitReadDiffParams): Promise<FileDiff>;
  readPatch(input: GitReadPatchParams): Promise<FilePatch>;
  listChanges(input: GitListChangesParams): Promise<GitChanges>;
}

/** The folder git reads: the `root` the client named, else the workspace folder. */
async function checkoutRoot(
  workspaces: GitWorkspaceLookup,
  input: { workspaceId: string; root?: string },
): Promise<string> {
  return input.root ?? (await workspaces.root(input.workspaceId));
}

/** The absolute path a request names: under the `root` it gave, else under the workspace's guard. */
async function targetOf(
  workspaces: GitWorkspaceLookup,
  input: { workspaceId: string; root?: string; path: string },
): Promise<string> {
  return input.root !== undefined
    ? join(input.root, input.path)
    : await workspaces.resolve(input.workspaceId, input.path);
}

// @unit git.methods Contribute the git handlers
// Diffs are read from one checkout at a time: the workspace root with its
// kernel path guard, or a `root` the client names (a worktree beside the
// workspace), which is read as given, like the explorer's tree root.
// Inputs arrive validated by the tRPC router, so the handlers take them as is.
export function createGitMethods(workspaces: GitWorkspaceLookup, git: GitService): GitMethods {
  return {
    // @unit git.method-read-diff Read both sides of one workspace file's diff
    async readDiff(input: GitReadDiffParams) {
      const root = await checkoutRoot(workspaces, input);
      const target = await targetOf(workspaces, input);
      const host = await workspaces.host(input.workspaceId);
      if (input.against !== undefined) {
        // An absolute path is read as given: a workspace is not a file boundary (docs/placement.md).
        const against = isAbsolute(input.against)
          ? input.against
          : await workspaces.resolve(input.workspaceId, input.against);
        // @call git.compare-files Compare the two files, outside any repository
        return git.compareFiles(host.id, against, target);
      }
      // @call git.file-diff Compare HEAD, or the range's base, with the other side
      return git.readFileDiff(host.id, root, target, input.range);
    },
    // @unit git.method-read-patch Read one workspace file's changes as a unified diff
    async readPatch(input: GitReadPatchParams) {
      const root = await checkoutRoot(workspaces, input);
      const target = await targetOf(workspaces, input);
      const host = await workspaces.host(input.workspaceId);
      // @call git.file-patch Diff HEAD, or the range's base, with the other side
      return git.readFilePatch(host.id, root, target, {
        ...(input.range !== undefined ? { range: input.range } : {}),
        ...(input.ignoreWhitespace !== undefined
          ? { ignoreWhitespace: input.ignoreWhitespace }
          : {}),
        ...(input.fresh !== undefined ? { fresh: input.fresh } : {}),
      });
    },
    // @unit git.method-list-changes List the files a review covers
    async listChanges(input: GitListChangesParams) {
      const root = await checkoutRoot(workspaces, input);
      const host = await workspaces.host(input.workspaceId);
      // @call git.list-changes List the files that differ across the range
      return git.listChanges(host.id, root, MAX_REVIEW_CHANGES, input.range);
    },
  };
}
