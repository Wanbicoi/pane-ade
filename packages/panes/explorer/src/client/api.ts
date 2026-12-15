import { type GitSyncStatus, gitSyncStatusSchema } from "@pane-ade/contracts/git";
import { type TrpcMutations, type TrpcQueries, trpcQuery, trpcSend } from "@pane-ade/ui";
import {
  type ExplorerGitChanges,
  type ExplorerGitChangesParams,
  type ExplorerGitStatusParams,
  type ExplorerListing,
  type ExplorerListParams,
  type ExplorerWatchParams,
  parseExplorerGitChanges,
  parseExplorerListing,
} from "../shared/index.ts";

/*
 * NOTE: Explorer slice of the typed RPC map. Declared in the owning pane so the
 * kernel never names pane vocabulary; deleting the pane drops the slice
 * with it.
 */
declare module "@pane-ade/ui" {
  interface TrpcQueries {
    "explorer.list": { input: ExplorerListParams; output: unknown };
    "explorer.gitChanges": { input: ExplorerGitChangesParams; output: unknown };
    "explorer.gitStatus": { input: ExplorerGitStatusParams; output: unknown };
  }
  interface TrpcMutations {
    "explorer.watch": { input: ExplorerWatchParams; output: unknown };
  }
}

// @unit explorer.list-directory-client List a workspace directory through RPC
export async function listDirectory(
  workspaceId: string,
  root: string,
  dir: string,
  options: { relative: string; showHidden: boolean },
): Promise<ExplorerListing> {
  // @call explorer.method-list The server lists the folder
  // @call ui.trpc-query List the directory
  const input: TrpcQueries["explorer.list"]["input"] = {
    workspaceId,
    root,
    dir,
    relative: options.relative,
    showHidden: options.showHidden,
  };
  const raw = await trpcQuery("explorer.list", input);
  // @call explorer.parse-listing Validate the response
  const listing = parseExplorerListing(raw);
  if (!listing) throw new Error("invalid explorer response");
  return listing;
}

// @unit explorer.git-changes-client Fetch the workspace changed files through RPC
export async function fetchGitChanges(
  workspaceId: string,
  root: string,
  range: string | null,
): Promise<ExplorerGitChanges> {
  // @call explorer.method-git-changes The server lists the changed files
  // @call ui.trpc-query List the changed files
  const raw = await trpcQuery("explorer.gitChanges", {
    workspaceId,
    root,
    ...(range !== null ? { range } : {}),
  });
  // @call explorer.parse-git-changes Validate the response
  const changes = parseExplorerGitChanges(raw);
  if (!changes) throw new Error("invalid explorer response");
  return changes;
}

// @unit explorer.git-status-client Fetch the branch and its divergence through RPC
export async function fetchGitStatus(
  workspaceId: string,
  root: string,
  options: { fetch: boolean },
): Promise<GitSyncStatus> {
  // @call explorer.method-git-status The server asks git for the branch
  // @call ui.trpc-query Read the branch status
  const raw = await trpcQuery("explorer.gitStatus", {
    workspaceId,
    root,
    fetch: options.fetch,
  });
  const status = gitSyncStatusSchema.safeParse(raw);
  if (!status.success) throw new Error("invalid explorer response");
  return status.data;
}

// @unit explorer.watch-pane Publish the expanded directories of one tree pane
export function watchPane(
  paneId: string,
  workspaceId: string,
  root: string,
  paths: readonly string[],
): void {
  const input: TrpcMutations["explorer.watch"]["input"] = {
    paneId,
    workspaceId,
    root,
    paths: [...paths],
  };
  // @call explorer.method-watch The server updates the watched folders
  trpcSend("explorer.watch", input, { severity: "warning", key: "explorer.watch" });
}
