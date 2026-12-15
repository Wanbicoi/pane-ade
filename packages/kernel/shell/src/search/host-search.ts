import type { SearchProvider, SearchRequest, SearchResult } from "@pane-ade/sdk/client";
import { hostChoices } from "@pane-ade/ui";

type Hit = Omit<SearchResult, "kind">;

// @unit client.search-hosts Search the hosts a workspace can run on
// Served to `workbench.pick` when adding a workspace. The default host is first and
// marked; typing narrows the list by name.
async function fetchHosts({ query }: SearchRequest): Promise<{ results: Hit[] }> {
  const wanted = query.trim().toLowerCase();
  // @call ui.host-choices List the hosts
  const results = hostChoices()
    .filter((choice) => choice.name.toLowerCase().includes(wanted))
    .map(
      (choice, index): Hit => ({
        key: `host:${choice.name}`,
        title: choice.name,
        subtitle: choice.where,
        ...(choice.isDefault ? { badge: "default" } : {}),
        score: 1000 - index,
        value: choice.name,
        // A host is only ever picked, never opened.
        run: () => undefined,
      }),
    );
  return { results };
}

export const HOST_SEARCH_PROVIDER: SearchProvider = {
  kind: "host",
  mixed: false,
  fetchEmpty: true,
  fetch: fetchHosts,
};
