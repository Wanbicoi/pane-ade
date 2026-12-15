import type { GitChanges, GitService, GitSyncStatus } from "@pane-ade/contracts/git";
import { PaneAdeError, type WorkspaceLookup } from "@pane-ade/sdk";
import type { z } from "zod";
import type { ExplorerWatchService } from "../shared/contract/index.ts";
import { EXPLORER_MAX_CHANGES, type ExplorerConfig } from "../shared/index.ts";
import type { ExplorerListing } from "../shared/listing.ts";
import {
  explorerGitChangesParams,
  explorerGitStatusParams,
  explorerListParams,
  explorerWatchParams,
} from "../shared/params.ts";
import { listDirectory } from "./source.ts";

export type ExplorerWorkspaceLookup = Pick<WorkspaceLookup, "root" | "locate" | "host">;

export {
  explorerGitChangesParams,
  explorerGitStatusParams,
  explorerListParams,
  explorerWatchParams,
};

interface ExplorerMethods {
  list(input: z.infer<typeof explorerListParams>): Promise<ExplorerListing>;
  gitChanges(input: z.infer<typeof explorerGitChangesParams>): Promise<GitChanges>;
  gitStatus(input: z.infer<typeof explorerGitStatusParams>): Promise<GitSyncStatus>;
  watch(input: z.infer<typeof explorerWatchParams>): Promise<null>;
}

// @unit explorer.methods Contribute the explorer handlers
// Listing is stateless; watch replaces one pane's expanded set so the
// watcher can keep the union of directories that clients can currently see, each on
// the host its workspace runs on.
// The kernel guard resolves the root and the listed directory, so the client
// only ever names a workspace and a relative path.
// Inputs arrive validated by the tRPC router, so the handlers take them as is.
export function createExplorerMethods(
  watcher: ExplorerWatchService,
  workspaces: ExplorerWorkspaceLookup,
  readConfig: () => ExplorerConfig,
  git: GitService,
): ExplorerMethods {
  return {
    // @unit explorer.method-list List a folder for a client
    async list(input: z.infer<typeof explorerListParams>) {
      const { relative } = input;
      const host = await workspaces.host(input.workspaceId);
      // NOTE: A folder behind a symlink may live anywhere the host can read, so the
      // client names it by absolute path and the guard canonicalizes it.
      const located = await workspaces.locate(input.workspaceId, input.dir);
      if (!located.ok) {
        throw new PaneAdeError(
          located.reason === "permission" ? "directory is not readable" : "directory is missing",
        );
      }
      // @call explorer.list-directory Read, filter and sort the folder
      return listDirectory(host.fs, located.path, relative, {
        showHidden: input.showHidden === true,
        ignore: readConfig().ignore,
        hidden: readConfig().hidden,
      });
    },
    // @unit explorer.method-git-changes List the files git reports as changed
    async gitChanges(input: z.infer<typeof explorerGitChangesParams>) {
      const host = await workspaces.host(input.workspaceId);
      // @call git.list-changes Ask git for the changed files
      return git.listChanges(host.id, input.root, EXPLORER_MAX_CHANGES, input.range);
    },
    // @unit explorer.method-git-status Serve the branch and its divergence
    async gitStatus(input: z.infer<typeof explorerGitStatusParams>) {
      const host = await workspaces.host(input.workspaceId);
      // @call git.fetch-status Fetch the remote and report the divergence
      return git.fetchStatus(host.id, input.root, { fetch: input.fetch });
    },
    // @unit explorer.method-watch Replace the watched folders of one pane
    async watch(input: z.infer<typeof explorerWatchParams>) {
      const host = await workspaces.host(input.workspaceId).catch(() => null);
      if (!host) {
        // @call explorer.forget-pane Stop watching a pane with no workspace
        await watcher.forgetPane(input.paneId);
        return null;
      }
      // @call explorer.track-pane Watch the pane's folders
      await watcher.setPane(input.paneId, input.workspaceId, host.id, input.root, input.paths);
      return null;
    },
  };
}
