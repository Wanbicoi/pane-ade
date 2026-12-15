import { selectionActionArgsSchema } from "@pane-ade/sdk";
import type { ClientContext, ClientManifest, PaneView, PickSession } from "@pane-ade/sdk/client";
import { linkOpenContext } from "@pane-ade/sdk/client";
import { clientState, reportError, trpcSend, workbench } from "@pane-ade/ui";
import { floatPanes, getRuntime } from "@pane-ade/ui/host";
import { SEARCH_PROVIDERS } from "./providers.ts";
import { SearchPane } from "./SearchPane.tsx";
import { useSearchState } from "./state.ts";
import { prefixForFilter } from "./useSearchSources.ts";

const SCOPE_FILTER: Readonly<Record<string, string>> = {
  files: "file",
  text: "text",
  all: "mixed",
};

// rules: TS-39 exception — the arguments belong to whichever command opened the
// pane, so search narrows only the fields it reads; remove when command args are
// typed by their command.
function linkQuery(args?: Record<string, unknown>): string | undefined {
  if (typeof args?.query !== "string" || args.query === "") return undefined;
  const scope = typeof args.scope === "string" ? args.scope : "files";
  const filter = SCOPE_FILTER[scope];
  if (filter === undefined) {
    reportError(`unknown search scope: ${scope}`, { severity: "warning", source: "search.open" });
    return undefined;
  }
  const prefix = prefixForFilter(filter, getRuntime().searchProviders);
  return prefix === "" ? args.query : `${prefix} ${args.query}`;
}

// @unit client.search-open-search Open the all-in-one search
// A `kind` argument lists only the provider of that kind (any pane's own,
// so no pane is named here); a `query` argument, with a `scope` of files,
// text or all and an optional `autoOpen`, searches for text a link supplied;
// a plain open clears them all.
function openSearch(args?: Record<string, unknown>): void {
  const kind = typeof args?.kind === "string" && args.kind !== "" ? args.kind : null;
  const query = linkQuery(args);
  const search = useSearchState.getState();
  if (query !== undefined) {
    // @call client.search-start-query Search for the text the link supplied
    search.startQuery(query, { autoOpen: args?.autoOpen === true });
  } else if (kind) {
    // @call client.search-start-scoped List only one provider's results
    search.startScoped(kind);
  } else {
    // @call client.search-clear-target Search everything
    search.clearTarget();
  }

  // A link names the pane it was clicked in and where to open; a plain open names neither.
  const linked = typeof args?.sourcePaneId === "string" ? linkOpenContext(args) : {};
  // @call ui.open Reveal the search pane, or create it (search is a singleton)
  void workbench.open({ target: { kind: "pane", type: "search" }, ...linked });
}

/** A search box holds one line: the selection's first non-blank line, capped. */
const MAX_SELECTION_QUERY = 200;

// @unit client.search-selection Search the workspace for the text selected in a pane
// A selection action: the toolbar or a key binding hands it the selection. The
// first non-blank line becomes a text search, since a query is one line.
function searchSelection(args?: Record<string, unknown>): void {
  const parsed = selectionActionArgsSchema.safeParse(args);
  if (!parsed.success) {
    reportError("search.selection needs a selection", {
      severity: "warning",
      source: "search.selection",
    });
    return;
  }
  const line = parsed.data.selection.text
    .split("\n")
    .map((part) => part.trim())
    .find((part) => part !== "");
  if (line === undefined) return;
  // @call client.search-open-search Search for the line as text
  openSearch({ query: line.slice(0, MAX_SELECTION_QUERY), scope: "text" });
}

// @unit client.search-pick-session Let the user make a run of choices in this pane
// Registered as the picker. The pane opens at the session's first pick and stays open
// until the asker ends the session (or the user gives up), so each pick resolves with the
// row chosen, or null once the user closes the pane.
function beginPickSession(): PickSession {
  // @call client.search-begin-session Open the session
  const id = useSearchState.getState().beginSession();
  let shown = false;
  return {
    pick: (request) => {
      // @call client.search-start-pick Start the pick
      const chosen = useSearchState.getState().startPick(id, request);
      if (!shown && useSearchState.getState().session === id) {
        shown = true;
        // @call ui.open Reveal the search pane, or create it (search is a singleton)
        void workbench.open({ target: { kind: "pane", type: "search" } });
      }
      return chosen;
    },
    end: () => {
      // @call client.search-end-session End the session
      const ended = useSearchState.getState().endSession(id);
      // NOTE: Only a session that showed the pane closes it, and only when the user has not
      // already closed it (that ended the session first).
      if (!ended || !shown) return;
      const open = floatPanes(clientState()).find((pane) => pane.type === "search");
      // @call ui.trpc-send Close the search pane
      if (open) trpcSend("pane.close", { paneId: open.id });
    },
  };
}

// @unit client.search-go-to-workspace Open the search scoped to workspaces
// Works from any layout, including a workspace that has no
// workspaces pane, because search is a singleton in a float.
function goToWorkspace(): void {
  const search = useSearchState.getState();
  // @call client.search-clear-target Drop any picker or scope
  search.clearTarget();
  // @call client.search-set-query Start a workspace query
  search.setQuery("~ ");
  // @call client.search-open-search Open search
  openSearch();
}

// @unit client.search-toggle-hidden-command Flip the hidden switch from the keymap or the palette
function toggleHidden(): void {
  // @call client.search-toggle-hidden Flip the hidden switch
  useSearchState.getState().toggleShowHidden();
}

// @unit client.search-toggle-within Limit the text search to the files of the results on screen, or lift the limit
// Reads the files the open pane publishes; with no file on screen it does nothing.
function toggleWithin(): void {
  const search = useSearchState.getState();
  if (search.within) {
    // @call client.search-set-within Lift the limit to the earlier results
    search.setWithin(null);
    return;
  }
  const files = search.readResultFiles();
  if (files.length === 0) return;
  // @call client.search-set-within Limit the text search to the files of these results
  search.setWithin(files);
  // @call client.search-set-query Switch to the text search, ready for the grep
  search.setQuery(`${prefixForFilter("text", getRuntime().searchProviders)} `);
}

// @unit client.search-pane-search Search pane #pane
const searchView: PaneView = {
  icon: "search",
  title: () => "search",
  // @call client.search-pane Show the search box and ranked results
  // @call client.search-focus-input Focus the search box when the pane opens
  // @call client.search-focus-input-on-target Focus the search box when a file picker starts
  // @call client.search-type-query Type a query, optionally with an @ > # ~ prefix
  // @call client.search-key-down Move, accept, switch scope or close with the keyboard
  // @call client.search-accept-result Open a result, or run its secondary action
  // @call client.search-auto-open-single Open the only result when a link asked for it
  // @call client.search-scroll-active-result Keep the selected result in view
  // @call client.search-pane-search-commands Commands
  View: ({ pane }) => <SearchPane pane={pane} />,
};

// @unit client.search-client Contribute the search pane UI
// Search is shell chrome: the commands, workspaces and panes it ranks are
// projections of kernel state, so it is part of the built-in manifest and not a
// pane. It owns the ranked result list, the built-in providers, the picker
// and the commands that open the singleton search window.
export const searchShell = {
  views: { search: searchView },
  // @unit client.search-pane-search-commands Commands
  commandHandlers: {
    // @call client.search-open-search search.open — Open search
    "search.open": openSearch,
    // @call client.search-go-to-workspace search.workspaces — Go to workspace
    "search.workspaces": goToWorkspace,
    // @call client.search-selection search.selection — Search for the selected text
    "search.selection": searchSelection,
    // @call client.search-toggle-hidden-command search.toggleHidden — Toggle hidden files in search
    "search.toggleHidden": toggleHidden,
    // @call client.search-toggle-within search.toggleWithin — Limit text search to the results' files
    "search.toggleWithin": toggleWithin,
  },
  searchProviders: SEARCH_PROVIDERS,
  activate(ctx: ClientContext) {
    // @call client.search-pick-session Answer workbench.pick and workbench.pickSession
    ctx.registerPicker(beginPickSession);
  },
} satisfies Pick<ClientManifest, "views" | "commandHandlers" | "searchProviders" | "activate">;
