import type { SearchProvider, SearchRequest, SearchResult } from "@pane-ade/sdk/client";
import { fuzzyScore } from "@pane-ade/sdk/client";
import { getRuntime } from "@pane-ade/ui/host";

type Hit = Omit<SearchResult, "kind">;

// @unit client.search-pane-type Offer the pane types that can be opened at a spot, for a pick of kind `pane-type`
// The answer's value is the type. A pane that is chrome (it sizes to its content, the bar) or the
// search itself is never offered, since neither belongs in a tab or a split.
async function fetchPaneTypes({ query }: SearchRequest): Promise<{ results: Hit[] }> {
  const results: Hit[] = [];
  for (const pane of getRuntime().paneList) {
    if (pane.traits?.fixedSize === "fit" || pane.type === "search") continue;
    const score = query ? fuzzyScore(query, pane.type) : 100;
    if (score < 0) continue;
    results.push({
      key: `pane-type:${pane.type}`,
      title: pane.type,
      subtitle: "open a pane of this type here",
      score,
      value: pane.type,
      run: () => {},
    });
  }
  return { results };
}

export const PANE_TYPE_SEARCH_PROVIDER: SearchProvider = {
  kind: "pane-type",
  mixed: false,
  fetchEmpty: true,
  debounce: 0,
  fetch: fetchPaneTypes,
};
