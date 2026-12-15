import { type GitService, gitChangesSchema, gitSyncStatusSchema } from "@pane-ade/contracts/git";
import { parseWithSchema } from "@pane-ade/sdk";
import { t } from "@pane-ade/sdk/server";
import { z } from "zod";
import {
  EXPLORER_DEFAULT_CONFIG,
  type ExplorerConfig,
  type ExplorerWatchService,
  explorerConfigSchema,
  explorerGitChangesParams,
  explorerGitStatusParams,
  explorerListingSchema,
  explorerListParams,
  explorerWatchParams,
} from "../shared/index.ts";
import { createExplorerMethods, type ExplorerWorkspaceLookup } from "./methods.ts";

interface ExplorerRouterDeps {
  explorerWatcher: ExplorerWatchService;
  workspaces: ExplorerWorkspaceLookup;
  config: { sections: Record<string, unknown> };
  git: GitService;
}

// @unit explorer.trpc-router tRPC fragment for the explorer procedures
// Built with the shared SDK `t`. Listing is stateless; watch replaces
// one pane's expanded set so the watcher can keep the union of visible
// directories.
function buildExplorerRouter(deps: ExplorerRouterDeps) {
  const { explorerWatcher, workspaces, config, git } = deps;
  const explorerConfig = (): ExplorerConfig =>
    parseWithSchema(explorerConfigSchema, config.sections.explorer) ?? EXPLORER_DEFAULT_CONFIG;
  // @call explorer.methods Contribute the explorer handlers
  const methods = createExplorerMethods(explorerWatcher, workspaces, explorerConfig, git);
  return t.router({
    // @call explorer.method-list Serve a folder listing
    list: t.procedure
      .input(explorerListParams)
      .output(explorerListingSchema)
      .query(({ input }) => methods.list(input)),
    // @call explorer.method-git-changes Serve the changed files
    gitChanges: t.procedure
      .input(explorerGitChangesParams)
      .output(gitChangesSchema)
      .query(({ input }) => methods.gitChanges(input)),
    // @call explorer.method-git-status Serve the branch and its divergence
    gitStatus: t.procedure
      .input(explorerGitStatusParams)
      .output(gitSyncStatusSchema)
      .query(({ input }) => methods.gitStatus(input)),
    // @call explorer.method-watch Serve the watched folders
    watch: t.procedure
      .input(explorerWatchParams)
      .output(z.null())
      .mutation(({ input }) => methods.watch(input)),
  });
}

type ExplorerRouter = ReturnType<typeof buildExplorerRouter>;

// @unit explorer.create-router Create the explorer tRPC router
export function createExplorerRouter(deps: ExplorerRouterDeps): ExplorerRouter {
  // @call explorer.trpc-router Build the explorer procedures
  return buildExplorerRouter(deps);
}
