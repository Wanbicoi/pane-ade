/*
 * NOTE: What the search request is doing. `empty` is derived from the result count,
 * so the body renders exactly one of loading, error, empty or the results.
 */
export type SearchFetchStatus = "idle" | "loading" | "error" | "ready";
export type SearchStatus = SearchFetchStatus | "empty";

// @unit client.search-status Pick the results body state from the request and result count
// A refetch keeps the previous rows visible, so loading only wins when
// there is nothing to show yet.
export function searchStatus(fetch: SearchFetchStatus, resultCount: number): SearchStatus {
  if (fetch === "error") return "error";
  if (fetch === "loading" && resultCount === 0) return "loading";
  return resultCount === 0 ? "empty" : "ready";
}
