import { parseWithSchema, type WorkspaceLookup } from "@pane-ade/sdk";
import { t } from "@pane-ade/sdk/server";
import {
  SEARCH_DEFAULT_CONFIG,
  type SearchRules,
  searchConfigSchema,
  searchFilesParams,
  searchFilesResponseSchema,
  searchTextParams,
  searchTextResponseSchema,
} from "../shared/index.ts";
import type { FileIndex } from "./file-index.ts";

const DEFAULT_LIMIT = 50;
const MIN_LIMIT = 1;
const MAX_LIMIT = 200;
const MAX_QUERY_LENGTH = 256;

function clampLimit(raw: number | undefined): number {
  const limit = raw ?? DEFAULT_LIMIT;
  return Number.isInteger(limit) ? Math.min(Math.max(limit, MIN_LIMIT), MAX_LIMIT) : DEFAULT_LIMIT;
}

interface SearchRouterDeps {
  files: Pick<FileIndex, "search" | "searchText">;
  workspaces: Pick<WorkspaceLookup, "get" | "getActiveId">;
  config: { sections: Record<string, unknown> };
}

// @unit search.trpc-router tRPC fragment for the file and text search procedures
// Built with the shared SDK `t`. The workspace resolves server-side
// so the client never sends an absolute path; the limit is clamped before
// the index runs.
function buildSearchRouter(deps: SearchRouterDeps) {
  const { files, workspaces, config } = deps;
  // The config is read per request, so an edit applies to the next search.
  const rules = ({ showHidden }: { showHidden: boolean | undefined }): SearchRules => {
    const search =
      parseWithSchema(searchConfigSchema, config.sections.search) ?? SEARCH_DEFAULT_CONFIG;
    return { ignore: search.ignore, hidden: search.hidden, showHidden: showHidden === true };
  };
  return t.router({
    // @call search.route-files Serve file-name search
    // @unit search.route-files Serve a file-name search
    files: t.procedure
      .meta({
        description:
          "Find files by name in a workspace, ranked best first, honouring the search config's ignore and hidden rules.",
      })
      .input(searchFilesParams)
      .output(searchFilesResponseSchema)
      .query(async ({ input }) => {
        const workspaceId = input.workspaceId ?? (await workspaces.getActiveId());
        const workspace = workspaceId ? await workspaces.get(workspaceId) : null;
        if (!workspace) return { files: [] };
        // @call search.search Rank the workspace's files, on the host it runs on
        const hits = await files.search(
          workspace.host,
          workspace.path,
          input.q.slice(0, MAX_QUERY_LENGTH),
          clampLimit(input.limit),
          // NOTE: Never `undefined`: the call crosses JSON to the child, where a hole in the argument list becomes `null`.
          input.extensions ?? [],
          rules({ showHidden: input.showHidden }),
        );
        return { files: hits };
      }),

    // @call search.route-text Serve content search
    // @unit search.route-text Serve a content search
    text: t.procedure
      .meta({
        description:
          "Search file contents in a workspace for a literal, smart-case string with ripgrep. `partial` is true when the result was cut short.",
      })
      .input(searchTextParams)
      .output(searchTextResponseSchema)
      .query(async ({ input, signal }) => {
        const workspaceId = input.workspaceId ?? (await workspaces.getActiveId());
        const workspace = workspaceId ? await workspaces.get(workspaceId) : null;
        if (!workspace) return { matches: [], partial: false };
        // @call search.search-text Grep the workspace files, on the host it runs on
        return files.searchText(
          workspace.host,
          workspace.path,
          input.q.slice(0, MAX_QUERY_LENGTH),
          clampLimit(input.limit),
          rules({ showHidden: input.showHidden }),
          input.paths ?? [],
          signal,
        );
      }),
  });
}

type SearchRouter = ReturnType<typeof buildSearchRouter>;

// @unit search.create-router Create the search tRPC router
export function createSearchRouter(deps: SearchRouterDeps): SearchRouter {
  // @call search.trpc-router Build the file and text search procedures
  return buildSearchRouter(deps);
}
