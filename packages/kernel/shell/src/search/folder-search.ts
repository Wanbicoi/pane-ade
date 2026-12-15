import type { SearchProvider, SearchRequest, SearchResult } from "@pane-ade/sdk/client";
import { hostParam, namedHost, trpcQuery, trpcSend } from "@pane-ade/ui";

type Hit = Omit<SearchResult, "kind">;

// @unit client.search-folder-row One folder result; choosing it outside a pick adds the workspace
function folderRow(path: string, index: number, host: string | undefined, badge?: string): Hit {
  return {
    key: `folder:${path}`,
    title: path.split("/").pop() ?? path,
    subtitle: path,
    badge,
    // The server's order is the ranking: recents newest first, completions by name.
    score: 1000 - index,
    value: path,
    // Tab descends into the folder, so the next completions are its children.
    complete: `${path}/`,
    // @call server.app-add-workspace Add the folder as a workspace
    run: () => trpcSend("workspace.create", { path, ...hostParam(host) }),
  };
}

// @unit client.search-folders Search folders to add as a workspace, on the host a pick names
// With no query it lists the folders of workspaces removed from that host; a typed path
// is completed by the server on that host, so a folder outside every workspace can be
// chosen. The host comes from the pick's `host` option, else the one a new workspace gets.
async function fetchFolders({ query, options }: SearchRequest): Promise<{ results: Hit[] }> {
  const named = namedHost(options?.host);
  if (query.length === 0) {
    // @call workspace.recent List removed workspaces of the host to add again
    const recent = await trpcQuery("workspace.recent", hostParam(named));
    // @call client.search-folder-row Show a recent folder
    return { results: recent.map((path, index) => folderRow(path, index, named, "recent")) };
  }
  // @call workspace.list-dirs Complete the typed folder path on the host
  const paths = await trpcQuery("workspace.listDirs", { path: query, ...hostParam(named) });
  // @call client.search-folder-row Show a completed folder
  return { results: paths.map((path, index) => folderRow(path, index, named)) };
}

export const FOLDER_SEARCH_PROVIDER: SearchProvider = {
  kind: "folder",
  mixed: false,
  fetchEmpty: true,
  fetch: fetchFolders,
};
