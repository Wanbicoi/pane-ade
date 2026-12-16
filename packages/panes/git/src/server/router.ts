import { t } from "@pane-ade/sdk/server";
import { fileDiffSchema, filePatchSchema, gitChangesSchema } from "../shared/contract/index.ts";
import type { GitService } from "../shared/contract/service.ts";
import { gitListChangesParams, gitReadDiffParams, gitReadPatchParams } from "../shared/params.ts";
import { createGitMethods, type GitWorkspaceLookup } from "./methods.ts";

interface GitRouterDeps {
  workspaces: GitWorkspaceLookup;
  git: GitService;
}

// @unit git.trpc-router tRPC fragment for the git procedures
// Built with the shared SDK `t`. Diffs read one workspace path at a
// time; the workspace root resolves server-side so the client never sends
// an absolute path.
function buildGitRouter(deps: GitRouterDeps) {
  const { workspaces, git } = deps;
  // @call git.methods Build the handlers the procedures call
  const methods = createGitMethods(workspaces, git);
  return t.router({
    // @call git.method-read-diff Read a file's diff
    readDiff: t.procedure
      .meta({
        description:
          "Read one file's two sides (base and current) for a side-by-side diff, against HEAD, a range's base or another file.",
      })
      .input(gitReadDiffParams)
      .output(fileDiffSchema)
      .query(({ input }) => methods.readDiff(input)),
    // @call git.method-read-patch Read a file's changes as a unified diff
    readPatch: t.procedure
      .meta({
        description: "Read one file's changes as a unified diff, against HEAD or a range's base.",
      })
      .input(gitReadPatchParams)
      .output(filePatchSchema)
      .query(({ input }) => methods.readPatch(input)),
    // @call git.method-list-changes List the files a review covers
    listChanges: t.procedure
      .meta({
        description: "List the files that differ in the working tree, or across a revision range.",
      })
      .input(gitListChangesParams)
      .output(gitChangesSchema)
      .query(({ input }) => methods.listChanges(input)),
  });
}

type GitRouter = ReturnType<typeof buildGitRouter>;

// @unit git.create-router Create the git tRPC router
export function createGitRouter(deps: GitRouterDeps): GitRouter {
  // @call git.trpc-router Build the git procedures
  return buildGitRouter(deps);
}
