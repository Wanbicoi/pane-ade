import { paneSurfaceKind } from "@pane-ade/core";
import type { SearchContext, SearchProvider, SearchResult } from "@pane-ade/sdk/client";
import { fuzzyScore } from "@pane-ade/sdk/client";
import {
  getRecentCommands,
  paneTitle,
  previewTheme,
  themeChoices,
  trpcSend,
  workbench,
} from "@pane-ade/ui";

import { shortcutFor } from "../keymap/shortcuts.ts";
import { FILE_SEARCH_PROVIDERS } from "./file-search.ts";
import { FOLDER_SEARCH_PROVIDER } from "./folder-search.ts";
import { HOST_SEARCH_PROVIDER } from "./host-search.ts";
import { ICON_SEARCH_PROVIDER } from "./icon-search.ts";
import { NAME_SEARCH_PROVIDER } from "./name-search.ts";
import { PANE_TYPE_SEARCH_PROVIDER } from "./pane-type-search.ts";

const EMPTY_QUERY_LIMIT = 14;

const RECENT_LIFT = 20;

type Hit = Omit<SearchResult, "kind">;

// @unit client.search-commands Search commands
// Recently run commands lead an empty query, newest first, and get a small lift over equal matches.
function searchCommands({ query, commands, keymap }: SearchContext): Hit[] {
  const out: Hit[] = [];
  // @call ui.recent-commands Read recent command ids
  const recent = getRecentCommands();
  for (const command of commands) {
    if (command.id === "search.open") continue;
    const haystack = `${command.title} ${(command.keywords ?? []).join(" ")} ${command.id}`;
    const score = query ? fuzzyScore(query, haystack) : 200;
    if (score < 0) continue;
    const place = recent.indexOf(command.id);
    const lift = place < 0 ? 0 : RECENT_LIFT - place;
    // @call client.shortcut-for Find the key that runs the command
    const shortcut = shortcutFor(keymap, command.id);
    // @call ui.run-command Run command
    out.push({
      key: `command:${command.id}`,
      title: command.title,
      subtitle: command.id,
      badge: place < 0 ? "cmd" : "recent",
      ...(shortcut === undefined ? {} : { shortcut }),
      score: query ? score + 250 + lift : score + lift * 10,
      run: () => workbench.runCommand(command.id),
    });
  }
  return out;
}

// @unit client.search-workspaces Search workspaces
// Without a query the list keeps the workspace order.
function searchWorkspaces({ query, workspaces }: SearchContext): Hit[] {
  const out: Hit[] = [];
  for (const [index, workspace] of workspaces.entries()) {
    const score = query
      ? fuzzyScore(query, `${workspace.name} ${workspace.path}`)
      : 100 - index / 1000;
    if (score < 0) continue;
    // @call workspace.activate Activate workspace
    out.push({
      key: `workspace:${workspace.id}`,
      title: workspace.name,
      subtitle: workspace.path,
      score,
      run: () => trpcSend("workspace.activate", { workspaceId: workspace.id }),
    });
  }
  return out;
}

// @unit client.search-panes Search panes
// A pane on a float surface is badged as floating; any other pane is plain.
function searchPanes({ query, panes, surfaces }: SearchContext): Hit[] {
  const out: Hit[] = [];
  for (const pane of panes) {
    const label = paneTitle(pane);
    const floating = paneSurfaceKind(surfaces, pane) === "float";
    const meta = JSON.stringify(pane.config ?? {});
    const score = query ? fuzzyScore(query, `${label} ${pane.type} ${meta}`) : 90;
    if (score < 0) continue;
    // @call ui.focus-pane Focus pane
    out.push({
      key: `pane:${pane.id}`,
      title: label,
      subtitle: floating ? "floating" : "pane",
      badge: floating ? "float" : undefined,
      score: query ? score : score + 20,
      run: () => workbench.focusPane(pane.id),
    });
  }
  return out;
}

// @unit client.search-themes Search themes
// Choosing a theme previews it until reload, like `theme.try`; nothing is saved.
function searchThemes({ query }: SearchContext): Hit[] {
  const out: Hit[] = [];
  // @call ui.theme-choices List the configured themes
  for (const [index, theme] of themeChoices().entries()) {
    const score = query ? fuzzyScore(query, theme.name) : 100 - index / 1000;
    if (score < 0) continue;
    // @call ui.preview-theme Preview a theme until reload
    out.push({
      key: `theme:${theme.name}`,
      title: theme.name,
      ...(theme.previewed ? { badge: "previewing" } : {}),
      score,
      run: () => previewTheme(theme.name),
    });
  }
  return out;
}

/** The shell providers: kernel state and the workspace files. Panes contribute their own. */
export const SEARCH_PROVIDERS: readonly SearchProvider[] = [
  { kind: "command", prefix: ">", search: searchCommands },
  { kind: "workspace", prefix: "~", search: searchWorkspaces },
  { kind: "theme", prefix: "%", mixed: false, search: searchThemes },
  { kind: "pane", search: searchPanes },
  FOLDER_SEARCH_PROVIDER,
  HOST_SEARCH_PROVIDER,
  ICON_SEARCH_PROVIDER,
  PANE_TYPE_SEARCH_PROVIDER,
  NAME_SEARCH_PROVIDER,
  ...FILE_SEARCH_PROVIDERS,
];

// @unit client.search-build-results Build ranked search results
// Runs the planned providers' synchronous rows, adds what the fetching ones
// returned, then applies the empty-query view and the global score sort.
export function buildResults(
  context: SearchContext,
  limit: number,
  plan: { providers: readonly SearchProvider[]; mixed: boolean },
  fetched: readonly SearchResult[],
): SearchResult[] {
  const rows: SearchResult[] = plan.providers.flatMap((provider) =>
    (provider.search?.(context) ?? []).map((hit) => ({ ...hit, kind: provider.kind })),
  );
  rows.push(...fetched);

  if (plan.mixed && context.query.length === 0) {
    const top = rows.filter((result) => result.kind === "command" || result.kind === "workspace");
    return top.sort((a, b) => b.score - a.score).slice(0, EMPTY_QUERY_LIMIT);
  }

  return rows.sort((a, b) => b.score - a.score).slice(0, limit);
}
