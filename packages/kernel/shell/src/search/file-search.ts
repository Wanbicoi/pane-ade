import { parseWithSchema } from "@pane-ade/sdk";
import type {
  OpenPlacement,
  OpenRequest,
  SearchProvider,
  SearchRequest,
  SearchResult,
} from "@pane-ade/sdk/client";
import { fuzzyScore } from "@pane-ade/sdk/client";
import {
  type FileHit,
  parseSearchFilesResponse,
  parseSearchTextResponse,
  SEARCH_DEFAULT_CONFIG,
  type SearchFilesParams,
  type SearchTextParams,
  searchConfigSchema,
  type TextHit,
  type TextSearchResult,
} from "@pane-ade/search";
import {
  apiError,
  clientState,
  fileContentUrl,
  reportError,
  trpcQuery,
  workbench,
} from "@pane-ade/ui";
import { useSearchState } from "./state.ts";

type Hit = Omit<SearchResult, "kind">;

declare module "@pane-ade/ui" {
  interface TrpcQueries {
    "search.files": { input: SearchFilesParams; output: unknown };
    "search.text": { input: SearchTextParams; output: unknown };
  }
}

// @unit client.read-file-preview Read a file's text for a result preview
async function readFile(path: string, workspaceId: string, signal: AbortSignal): Promise<string> {
  // @call server.read-file Serve the file bytes
  const response = await fetch(fileContentUrl(path, workspaceId), { signal });
  if (!response.ok) throw new Error(await apiError(response, `read failed: ${path}`));
  return response.text();
}

// @unit client.search-files Search workspace files
async function searchFiles({
  workspaceId,
  query,
  limit,
  extensions,
  showHidden,
}: {
  workspaceId: string;
  query: string;
  limit: number;
  extensions: readonly string[] | undefined;
  showHidden: boolean;
}): Promise<FileHit[]> {
  // @call search.route-files The server ranks the workspace files
  // @call ui.trpc-query Search files
  const result = await trpcQuery("search.files", {
    workspaceId,
    q: query,
    limit,
    ...(extensions ? { extensions: [...extensions] } : {}),
    ...(showHidden ? { showHidden: true } : {}),
  });
  const body = parseSearchFilesResponse(result);
  if (!body) throw new Error("invalid file search response");
  return body.files;
}

// @unit client.fetch-text Fetch workspace content matches
// Returns the matches with the provider's `partial` flag, so a
// timed-out search is shown as incomplete instead of as the full answer.
async function searchText({
  workspaceId,
  query,
  limit,
  showHidden,
  within,
  signal,
}: {
  workspaceId: string;
  query: string;
  limit: number;
  showHidden: boolean;
  within: readonly string[] | undefined;
  signal: AbortSignal;
}): Promise<TextSearchResult> {
  // @call search.route-text The server greps the workspace files
  // @call ui.trpc-query Search file contents
  const result = await trpcQuery(
    "search.text",
    {
      workspaceId,
      q: query,
      limit,
      ...(showHidden ? { showHidden: true } : {}),
      ...(within ? { paths: [...within] } : {}),
    },
    { signal },
  );
  const body = parseSearchTextResponse(result);
  if (!body) throw new Error("invalid text search response");
  return body;
}

// @unit client.open-file-placement Resolve where search file results open
function openFilePlacement(): OpenPlacement {
  const sections = clientState().config?.sections ?? {};
  const config = parseWithSchema(searchConfigSchema, sections.search) ?? SEARCH_DEFAULT_CONFIG;
  return config.openPlacement;
}

// @unit client.open-search-file Open a search result: the first as a root split, the next by the configured placement
// The search pane closes as a result opens, so the file pane it last opened is the one the next
// result joins; the search pane itself is never the source. A closed file pane starts over with a
// root split. A failure is reported, never thrown into the pane that asked.
async function openSearchFile(
  target: OpenRequest["target"],
  placement: OpenPlacement,
): Promise<void> {
  try {
    const { lastFilePane, setLastFilePane } = useSearchState.getState();
    const from =
      lastFilePane !== undefined &&
      (clientState().panes ?? []).some((pane) => pane.id === lastFilePane)
        ? lastFilePane
        : undefined;
    // @call ui.open Open the file beside the last file pane, or as a root split
    const result = await workbench.open(
      from !== undefined
        ? { target, placement, from: { paneId: from }, recordOpenedBy: false }
        : { target, placement: "split" },
    );
    if (result.ok && result.paneId !== null) setLastFilePane(result.paneId);
  } catch (error) {
    reportError(error, { source: "search.open" });
  }
}

// rules: TS-39 exception — a pick's options belong to the pane that asked, so
// this narrows only the field the file provider reads; remove when pick options
// are typed by their kind.
function pickedExtensions(options: SearchRequest["options"]): string[] | undefined {
  const raw = options?.extensions;
  if (!Array.isArray(raw)) return undefined;
  const extensions = raw.filter((value): value is string => typeof value === "string");
  return extensions.length > 0 ? extensions : undefined;
}

// @unit client.search-file-results Search indexed files
// The server returns the files that contain the query's letters; the score ranks
// them here. A pick's `extensions` option narrows them on the server.
async function fetchFiles({
  query,
  workspaceId,
  limit,
  options,
  showHidden,
}: SearchRequest): Promise<{ results: Hit[] }> {
  if (!workspaceId) return { results: [] };
  // @call client.search-files Fetch matching file names
  const files = await searchFiles({
    workspaceId,
    query,
    limit,
    extensions: pickedExtensions(options),
    showHidden,
  });
  const out: Hit[] = [];
  for (const file of files) {
    const score = fuzzyScore(query, file.relative);
    if (score < 0) continue;
    // @call client.open-file-placement Resolve where the file opens
    const placement = openFilePlacement();
    out.push({
      key: `file:${file.path}`,
      title: file.relative.split("/").pop() ?? file.relative,
      subtitle: file.relative,
      score,
      value: file.path,
      preview: {
        key: file.path,
        path: file.path,
        load: (signal) => readFile(file.path, workspaceId, signal),
      },
      // @call client.open-search-file Open the file
      run: () => openSearchFile({ kind: "file", path: file.path }, placement),
    });
  }
  return { results: out };
}

// @unit client.text-results Turn content matches into search results
// Matches arrive ranked by ripgrep; the score only keeps that order
// through the shared sort.
function textRows(hits: readonly TextHit[], workspaceId: string): Hit[] {
  // @call client.open-file-placement Resolve where the match opens
  const placement = openFilePlacement();
  return hits.map((hit, index) => ({
    key: `text:${hit.path}:${hit.line}:${hit.col}`,
    title: hit.text || hit.relative,
    subtitle: `${hit.relative}:${hit.line}`,
    score: hit.text ? 1000 - index : 0,
    value: hit.path,
    preview: {
      key: hit.path,
      path: hit.path,
      load: (signal) => readFile(hit.path, workspaceId, signal),
      line: hit.line,
    },
    // @call client.open-search-file Open the match at its line
    run: () =>
      openSearchFile({ kind: "file", path: hit.path, line: hit.line, col: hit.col }, placement),
  }));
}

// @unit client.fetch-text-results Fetch content matches as search results
async function fetchText({
  query,
  workspaceId,
  limit,
  showHidden,
  within,
  signal,
}: SearchRequest): Promise<{ results: Hit[]; partial: boolean }> {
  if (!workspaceId) return { results: [], partial: false };
  // @call client.fetch-text Fetch content matches
  const found = await searchText({ workspaceId, query, limit, showHidden, within, signal });
  // @call client.text-results Turn the matches into rows
  return { results: textRows(found.matches, workspaceId), partial: found.partial };
}

/** @public The file and text providers of the shell search, also served to `workbench.pick`. */
export const FILE_SEARCH_PROVIDERS: readonly SearchProvider[] = [
  { kind: "file", prefix: "@", fetch: fetchFiles },
  { kind: "text", prefix: "#", mixed: false, debounce: 200, fetch: fetchText },
];
