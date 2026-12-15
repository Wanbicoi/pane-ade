import type { SearchProvider, SearchRequest, SearchResult } from "@pane-ade/sdk/client";

type Hit = Omit<SearchResult, "kind">;

// @unit client.search-name Offer the typed text as the one answer of a free-text pick (kind `name`)
// A `pick` of kind `name` turns the search box into a text prompt. With an empty
// box the row is the suggested default (`options.default`) and carries a null
// value, so the caller can tell "keep the default" from a typed answer. Typed
// text is the row's value as typed, trimmed.
async function fetchName({ query, options }: SearchRequest): Promise<{ results: Hit[] }> {
  const typed = query.trim();
  const fallback = typeof options?.default === "string" ? options.default : "";
  const keepsDefault = typed === "";
  return {
    results: [
      {
        key: keepsDefault ? "name:default" : "name:typed",
        title: keepsDefault ? fallback : typed,
        subtitle: keepsDefault ? "Enter keeps the default name" : "Enter uses this name",
        score: 1,
        value: keepsDefault ? null : typed,
        run: () => {},
      },
    ],
  };
}

export const NAME_SEARCH_PROVIDER: SearchProvider = {
  kind: "name",
  mixed: false,
  fetchEmpty: true,
  debounce: 0,
  fetch: fetchName,
};
