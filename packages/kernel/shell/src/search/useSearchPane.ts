import { parseWithSchema } from "@pane-ade/sdk";
import type { SearchResult } from "@pane-ade/sdk/client";
import { SEARCH_DEFAULT_CONFIG, searchConfigSchema } from "@pane-ade/search";
import {
  clientState,
  type Pane,
  subscribeClient,
  trpcSend,
  useClient,
  useClientState,
  useShellWorkspaceId,
} from "@pane-ade/ui";
import { floatPanes } from "@pane-ade/ui/host";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { shortcutFor } from "../keymap/shortcuts.ts";
import { buildResults } from "./providers.ts";
import { type PendingPick, useSearchState } from "./state.ts";
import { type SearchStatus, searchStatus } from "./status.ts";
import {
  answerKey,
  planSearch,
  prefixForFilter,
  searchPrefixes,
  useSearchSources,
} from "./useSearchSources.ts";

const NOT_SECONDARY = false;

/*
 * Everything the search pane renders, plus the handlers it emits. Kept out of
 * the component so the markup is a pure projection of this model.
 */
export interface SearchPaneModel {
  query: string;
  scoped: string | null;
  picking: PendingPick | null;
  scopes: readonly { prefix: string; kind: string }[];
  scopeFilter: string;
  /** Whether the hidden switch is on, so the paths the `hidden` patterns skip are searched too. */
  showHidden: boolean;
  /** How many files the text search is limited to (the within switch), or null when it is not. */
  within: number | null;
  /** The keys that flip the hidden and within switches, as the keymap writes them; absent when unbound. */
  shortcuts: { hidden?: string; within?: string };
  placeholder: string;
  ariaLabel: string;
  status: SearchStatus;
  emptyHint: string;
  results: SearchResult[];
  active: number;
  loading: boolean;
  partial: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  listRef: RefObject<HTMLUListElement | null>;
  onChange(value: string): void;
  onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>): void;
  onSelect(index: number): void;
  onAccept(result: SearchResult, secondary: boolean): void;
}

// @unit client.search-pane-model Own the query, the debounced requests and the selection of one search pane
// Providers run through the kernel registry; files and text go over
// the pane's own API. A result may re-scope or close this pane, so
// accepting one re-reads the store before deciding to close it.
export function useSearchPane(pane: Pane): SearchPaneModel {
  const query = useSearchState((s) => s.query);
  const setQuery = useSearchState((s) => s.setQuery);
  const picking = useSearchState((s) => s.picking);
  const clearTarget = useSearchState((s) => s.clearTarget);
  const finishPick = useSearchState((s) => s.finishPick);
  const endSession = useSearchState((s) => s.endSession);
  const scoped = useSearchState((s) => s.kind);
  const autoOpen = useSearchState((s) => s.autoOpen);
  const showHidden = useSearchState((s) => s.showHidden);
  const within = useSearchState((s) => s.within);
  const config = useClientState((s) => s.config);
  const runtime = useClient();
  const workspacePanes = useClientState((s) => s.panes);
  const surfacePanes = useClientState((s) => s.surfacePanes);
  const surfaces = useClientState((s) => s.surfaces);
  // The panes of the workspace and of the floats, which show over every workspace.
  const panes = useMemo(
    () => [...workspacePanes, ...floatPanes({ surfaces, surfacePanes })],
    [workspacePanes, surfacePanes, surfaces],
  );
  const workspaces = useClientState((s) => s.workspaces);
  const activeWorkspaceId = useShellWorkspaceId();
  const [selection, setSelection] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // @unit client.search-focus-input Focus the search box when the pane opens
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // @unit client.search-focus-input-on-target Focus the search box when a pick starts
  useEffect(() => {
    if (picking) inputRef.current?.focus();
  }, [picking]);

  const closed = useRef(false);
  const close = (): void => {
    if (closed.current) return;
    closed.current = true;
    // @call client.search-end-session Answer a pick nobody chose from, and end its session
    endSession();
    // @call client.search-set-query Forget the query
    setQuery("");
    // @call ui.trpc-send Close the search pane
    trpcSend("pane.close", { paneId: pane.id });
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  // @unit client.search-close-on-unfocus Close the search pane when focus moves to another pane
  // Only after this pane held focus, so a pane opened in the background survives
  // until the user has been in it; `null` (a pane removed) is not another pane.
  useEffect(() => {
    let held = clientState().focusedPaneId === pane.id;
    return subscribeClient((state) => {
      if (state.focusedPaneId === pane.id) held = true;
      else if (held && state.focusedPaneId !== null) closeRef.current();
    });
  }, [pane.id]);

  const limit = (
    parseWithSchema(searchConfigSchema, config?.sections.search) ?? SEARCH_DEFAULT_CONFIG
  ).limit;
  // @call client.search-plan-sources Choose what to fetch for the query
  const plan = planSearch(query, picking?.request ?? null, scoped, runtime.searchProviders);
  // @call client.search-sources Fetch the rows of the providers that need a request
  const sources = useSearchSources(plan, activeWorkspaceId, {
    options: picking?.request.options,
    showHidden,
    within,
    limit,
  });

  // @call client.search-build-results Rank the rows every planned provider returned
  const results = buildResults(
    {
      query: plan.needle,
      workspaces,
      panes,
      surfaces,
      commands: runtime.commandMeta,
      keymap: config?.keymap ?? null,
    },
    limit,
    plan,
    sources.fetched,
  );

  // The files the rows on screen show. The within switch reads them when it runs, through the
  // reader registered below, so the store keeps no copy of them.
  const resultFilesRef = useRef<readonly string[]>([]);
  resultFilesRef.current = [
    ...new Set(
      results.flatMap((row) =>
        row.kind === "file" || row.kind === "text"
          ? row.preview?.path === undefined
            ? []
            : [row.preview.path]
          : [],
      ),
    ),
  ];
  const setResultFilesReader = useSearchState((s) => s.setResultFilesReader);
  useEffect(() => {
    setResultFilesReader(() => resultFilesRef.current);
    // The pane is gone, so no command may read the files it showed.
    return () => setResultFilesReader(() => []);
  }, [setResultFilesReader]);

  // @call client.shortcut-for Find the key that runs each switch in this pane
  const shortcuts = {
    hidden: shortcutFor(config?.keymap, "search.toggleHidden", "search"),
    within: shortcutFor(config?.keymap, "search.toggleWithin", "search"),
  };

  // @call client.search-status Pick loading, empty or ready
  const status = searchStatus(sources.status, results.length);
  const emptyHint = sources.partial
    ? "partial results"
    : picking && query.length === 0
      ? `type to search ${picking.request.kind}`
      : "no matches";
  // NOTE: Derived, not mirrored into state: a query change shrinks the list under a
  // selection the user set on the previous results.
  const active = Math.min(selection, Math.max(0, results.length - 1));

  // @unit client.search-scroll-active-result Keep the selected result in view
  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-result-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  // @unit client.search-accept-result Open a result, or run its secondary action
  const accept = (searchResult: SearchResult, secondary: boolean): void => {
    if (picking) {
      // @call client.search-finish-pick Hand the chosen row to the pane that asked
      finishPick(searchResult);
      // NOTE: The pane stays open: whoever asked closes it by ending the session, after its
      // last pick, so a chain of picks reuses this pane and a lone pick closes it at once.
      return;
    } else {
      // NOTE: A result may re-scope this very pane (the "run a task" command opens search
      // scoped to tasks); closing it then would swallow what the command just opened.
      const before = useSearchState.getState();
      if (secondary && searchResult.secondary) searchResult.secondary();
      else searchResult.run();
      const after = useSearchState.getState();
      if (
        after.query !== before.query ||
        after.kind !== before.kind ||
        after.picking !== before.picking ||
        after.session !== before.session
      ) {
        return;
      }
    }
    close();
  };

  // @unit client.search-auto-open-single Open the only result when a link asked for it
  // Waits for the request that answers this very query, so a list left over
  // from the previous query never counts; typing clears `autoOpen`, so only
  // the link's own query is accepted.
  // rules: RC-21 exception — the sole result exists only after an async request
  // settles and the rows are derived here, so there is no event to run it from;
  // remove when the sources hook can hand the settled rows to a callback.
  const only = results.length === 1 ? results[0] : undefined;
  const answeredPlan = sources.answered === answerKey(plan);
  // NOTE: The rows are new objects each render and `accept` closes over them; the ref
  // keeps the latest `accept`, and clearing `autoOpen` first makes repeat runs a no-op.
  const acceptRef = useRef(accept);
  acceptRef.current = accept;
  useEffect(() => {
    if (!autoOpen || sources.status !== "ready" || !answeredPlan || !only) return;
    useSearchState.setState({ autoOpen: false });
    // @call client.search-accept-result Open the only result
    acceptRef.current(only, NOT_SECONDARY);
  }, [autoOpen, sources.status, answeredPlan, only]);

  // @unit client.search-key-down Move, accept, switch scope or close with the keyboard
  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelection(results.length > 0 ? (active + 1) % results.length : 0);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelection(results.length > 0 ? (active - 1 + results.length) % results.length : 0);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const chosen = results[active];
      // @call client.search-accept-result Open the selected result
      if (chosen) accept(chosen, event.metaKey || event.ctrlKey);
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      const completion = results[active]?.complete;
      if (completion === undefined) return;
      // @call client.search-set-query Complete the query with the selected row
      setQuery(query.slice(0, query.length - plan.needle.length) + completion);
      setSelection(0);
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      // NOTE: Arrows move the caret once there is text to edit; they switch scope only
      // while nothing but the scope prefix is typed.
      if (picking || scoped || plan.needle.length > 0) return;
      event.preventDefault();
      // @call client.search-prefix-for-filter Find the current scope's prefix
      const prefixes = searchPrefixes(runtime.searchProviders);
      const index = prefixes.indexOf(prefixForFilter(plan.filter, runtime.searchProviders));
      const step = event.key === "ArrowRight" ? 1 : -1;
      const next = prefixes[(index + step + prefixes.length) % prefixes.length] ?? "";
      // @call client.search-set-query Switch to the neighbouring scope
      setQuery(next === "" ? "" : `${next} `);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      if (query.length > 0) {
        // @call client.search-set-query Clear the query
        setQuery("");
      } else {
        // @call client.search-clear-target Leave the pick
        clearTarget();
        close();
      }
    }
  };

  const scopes = runtime.searchProviders.flatMap((provider) =>
    provider.prefix === undefined ? [] : [{ prefix: provider.prefix, kind: provider.kind }],
  );
  const placeholder = scoped
    ? `search ${scoped}…`
    : picking
      ? typeof picking.request.options?.placeholder === "string"
        ? picking.request.options.placeholder
        : `search ${picking.request.kind}…`
      : `search everything… ${scopes.map(({ prefix, kind }) => `${prefix}${kind}`).join(" ")}`;
  const ariaLabel = scoped
    ? `Search ${scoped}`
    : picking
      ? `Search ${picking.request.kind}`
      : "Search everything";

  return {
    query,
    scoped,
    picking,
    scopes,
    scopeFilter: plan.filter,
    showHidden,
    within: within?.length ?? null,
    shortcuts,
    placeholder,
    ariaLabel,
    status,
    emptyHint,
    results,
    active,
    loading: sources.status === "loading",
    partial: sources.partial,
    inputRef,
    listRef,
    // @unit client.search-type-query Type in the search box
    onChange: (value) => {
      // @call client.search-set-query Replace the query text
      setQuery(value);
      setSelection(0);
    },
    onKeyDown,
    onSelect: setSelection,
    onAccept: accept,
  };
}
