import { WORKSPACE_ICONS } from "@pane-ade/core";
import type { SearchProvider, SearchRequest, SearchResult } from "@pane-ade/sdk/client";

type Hit = Omit<SearchResult, "kind">;

// @unit client.search-icons Search the icons a workspace can show on the bar
// Served to `workbench.pick` when choosing a workspace's icon. The list is the
// theme icons every example theme draws; typing narrows it by name.
function fetchIcons({ query }: SearchRequest): Promise<{ results: Hit[] }> {
  const wanted = query.trim().toLowerCase();
  const results = WORKSPACE_ICONS.filter((icon) => icon.includes(wanted)).map(
    (icon, index): Hit => ({
      key: `icon:${icon}`,
      title: icon,
      icon,
      score: 1000 - index,
      value: icon,
      // An icon is only ever picked, never opened.
      run: () => undefined,
    }),
  );
  return Promise.resolve({ results });
}

export const ICON_SEARCH_PROVIDER: SearchProvider = {
  kind: "icon",
  mixed: false,
  fetchEmpty: true,
  fetch: fetchIcons,
};
