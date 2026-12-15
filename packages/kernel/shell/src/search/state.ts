import type { PickRequest, SearchResult } from "@pane-ade/sdk/client";
import { create } from "zustand";

export interface PendingPick {
  request: PickRequest;
  resolve: (result: SearchResult | null) => void;
}

interface SearchState {
  query: string;
  session: number | null;
  picking: PendingPick | null;
  kind: string | null;
  autoOpen: boolean;
  /** Search the paths the `hidden` patterns skip too (the hidden switch); lasts until the app reloads. */
  showHidden: boolean;
  /** Flip the hidden switch. */
  toggleShowHidden: () => void;
  /** Files the text search is limited to (a grep within the results of an earlier search); null searches everywhere. */
  within: readonly string[] | null;
  /** Limit the text search to these files, or lift the limit with null. */
  setWithin: (paths: readonly string[] | null) => void;
  /** Reads the files the rows on screen show; the open pane registers its reader and clears it when it unmounts. */
  readResultFiles: () => readonly string[];
  /** The file pane the last search result opened; the next result joins it. Undefined when none is known. */
  lastFilePane: string | undefined;
  setLastFilePane: (paneId: string | undefined) => void;
  setResultFilesReader: (read: () => readonly string[]) => void;
  setQuery: (query: string) => void;
  beginSession: () => number;
  endSession: (id?: number) => boolean;
  startPick: (session: number, request: PickRequest) => Promise<SearchResult | null>;
  finishPick: (result: SearchResult) => void;
  cancelPick: () => void;
  startScoped: (kind: string) => void;
  startQuery: (query: string, options: { autoOpen: boolean }) => void;
  clearTarget: () => void;
}

/** NOTE: Ids of pick sessions; a counter apart from the store, so an id is never reused after a session ends. */
let lastSession = 0;

export const useSearchState = create<SearchState>((set, get) => ({
  query: "",
  session: null,
  picking: null,
  kind: null,
  autoOpen: false,
  showHidden: false,
  // @unit client.search-toggle-hidden Flip whether search lists hidden files
  toggleShowHidden: () => set((state) => ({ showHidden: !state.showHidden })),
  within: null,
  // @unit client.search-set-within Limit the text search to the files of earlier results
  setWithin: (paths) => set({ within: paths }),
  readResultFiles: () => [],
  lastFilePane: undefined,
  setLastFilePane: (paneId) => set({ lastFilePane: paneId }),
  setResultFilesReader: (read) => set({ readResultFiles: read }),
  // @unit client.search-set-query Replace the query text
  // Typing cancels a pending auto-open: the user is now choosing.
  setQuery: (query) => set({ query, autoOpen: false }),
  // @unit client.search-begin-session Open a run of picks that the pane stays open for
  // A session still open is ended first, so its caller is answered and nothing waits forever.
  beginSession: () => {
    get().endSession();
    const id = ++lastSession;
    set({ session: id });
    return id;
  },
  // @unit client.search-end-session End a pick session and forget what it showed
  // An asker is answered with null when it still waits. Ending twice does nothing, and
  // a session that is no longer the open one is not touched, so an old asker finishing
  // late cannot close a newer one.
  endSession: (id) => {
    const current = get().session;
    if (current === null || (id !== undefined && id !== current)) return false;
    get().cancelPick();
    set({ session: null, query: "", kind: null, autoOpen: false, within: null });
    return true;
  },
  // @unit client.search-start-pick Make search the chooser for one kind of result
  // A pick still waiting is answered with null first, so no caller waits forever. The
  // query and scope of the pick before it are cleared, so nothing typed there shows here.
  // A session that is over answers null without showing anything.
  startPick: (session, request) => {
    if (get().session !== session) return Promise.resolve(null);
    get().picking?.resolve(null);
    return new Promise((resolve) => {
      set({ query: "", autoOpen: false, kind: null, picking: { request, resolve } });
    });
  },
  // @unit client.search-finish-pick Answer the pending pick with the chosen result
  finishPick: (result) => {
    const pending = get().picking;
    set({ picking: null });
    pending?.resolve(result);
  },
  // @unit client.search-cancel-pick Answer the pending pick with no choice
  cancelPick: () => {
    const pending = get().picking;
    if (!pending) return;
    set({ picking: null });
    pending.resolve(null);
  },
  // @unit client.search-start-scoped List only one provider's results
  startScoped: (kind) => {
    get().endSession();
    set({ query: "", kind, autoOpen: false, within: null });
  },
  // @unit client.search-start-query Search for text a link supplied
  startQuery: (query, { autoOpen }) => {
    get().endSession();
    set({ query, kind: null, autoOpen, within: null });
  },
  // @unit client.search-clear-target Drop any pick and provider scope
  clearTarget: () => {
    get().endSession();
    set({ kind: null, autoOpen: false, within: null });
  },
}));
