import type { Host } from "@pane-ade/sdk";
import type { GitService } from "../shared/contract/index.ts";
import { compareFiles, createFetchStatus, listChanges, readFileDiff } from "./git.ts";
import { createPatchReader } from "./patch.ts";

type HostFor = (hostId: string) => Promise<Host>;

// @unit git.create-service Compose the git service from its operations
// Each call names the host the repository is on, so one service answers for a
// workspace on this machine and one on another host alike.
export function createGitService(hostFor: HostFor): GitService {
  const fetchStatus = createFetchStatus();
  const readPatch = createPatchReader();
  return {
    // @call git.list-changes List changed files
    listChanges: async (hostId, workspaceRoot, max, range) =>
      listChanges(await hostFor(hostId), workspaceRoot, max, range),
    // @call git.file-diff Read one file's diff
    readFileDiff: async (hostId, workspaceRoot, absolutePath, range) =>
      readFileDiff(await hostFor(hostId), workspaceRoot, absolutePath, range),
    // @call git.create-patch-reader Read one file's changes as a unified diff
    readFilePatch: async (hostId, workspaceRoot, absolutePath, options) =>
      readPatch({ hostId, host: await hostFor(hostId), workspaceRoot, absolutePath, options }),
    // @call git.compare-files Read two files as the two sides of a diff
    compareFiles: async (hostId, basePath, currentPath) =>
      compareFiles(await hostFor(hostId), basePath, currentPath),
    // @call git.fetch-status Fetch the remote and report the divergence
    fetchStatus: async (hostId, workspaceRoot, options) =>
      fetchStatus(await hostFor(hostId), workspaceRoot, options),
  };
}
