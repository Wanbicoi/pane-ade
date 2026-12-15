import { errorMessage } from "@pane-ade/sdk";
import { useEffect, useReducer, useRef } from "react";
import { expandFromRawCode, type HunkData, type HunkTokens } from "react-diff-view";
import { EXPAND_STEP } from "./PatchTable.tsx";
import { patchTokens } from "./patch-tokens.ts";

interface PatchViewState {
  /** The hunks on screen: the patch's own, and the lines the reader has asked to see between them. */
  hunks: HunkData[];
  /** Colours for `hunks`; null while they are being made, as tokens of other hunks would leave lines blank. */
  tokens: HunkTokens | null;
  /** Why the hidden lines or the colours could not be had; null when nothing failed. */
  failure: string | null;
}

type PatchViewAction =
  | { type: "expanded"; source: readonly string[]; start: number; end: number }
  | { type: "coloured"; tokens: HunkTokens }
  | { type: "failed"; message: string };

function reduce(state: PatchViewState, action: PatchViewAction): PatchViewState {
  if (action.type === "expanded") {
    const hunks = expandFromRawCode(state.hunks, [...action.source], action.start, action.end);
    return { hunks, tokens: null, failure: null };
  }
  if (action.type === "coloured") return { ...state, tokens: action.tokens };
  return { ...state, failure: action.message };
}

interface Options {
  /** The file the hunks belong to; its name picks the grammar that colours the code. */
  path: string;
  /** The patch's hunks; a different patch starts again, so the caller keys the view by it. */
  hunks: HunkData[];
  /** Reads the file as the patch's old side has it; null when it has none. */
  loadBase: () => Promise<string | null>;
}

interface PatchViewHandle extends PatchViewState {
  /** Show the lines hidden above `next`, below `previous`, a step at a time. */
  expand: (previous: HunkData | null, next: HunkData) => void;
}

// @unit git.use-patch-view Colour a patch's hunks and show the lines between them on request
// The old side of the file is read once, on the first request, and kept. Colours
// arrive after the lines, since the grammar loads on demand.
export function usePatchView({ path, hunks, loadBase }: Options): PatchViewHandle {
  const [state, dispatch] = useReducer(reduce, { hunks, tokens: null, failure: null });
  const base = useRef<Promise<string[] | null> | null>(null);

  useEffect(() => {
    let cancelled = false;
    // @call git.patch-tokens Colour the code and mark the changed words
    patchTokens(path, state.hunks)
      .then((tokens) => {
        if (!cancelled) dispatch({ type: "coloured", tokens });
      })
      .catch((reason: unknown) => {
        if (!cancelled) dispatch({ type: "failed", message: errorMessage(reason) });
      });
    return () => {
      cancelled = true;
    };
  }, [path, state.hunks]);

  const expand = (previous: HunkData | null, next: HunkData): void => {
    base.current ??= loadBase().then((text) => (text === null ? null : text.split("\n")));
    base.current
      .then((source) => {
        if (source === null) return;
        const gapStart = previous ? previous.oldStart + previous.oldLines : 1;
        const start = Math.max(gapStart, next.oldStart - EXPAND_STEP);
        dispatch({ type: "expanded", source, start, end: next.oldStart });
      })
      .catch((reason: unknown) => {
        base.current = null;
        dispatch({ type: "failed", message: errorMessage(reason) });
      });
  };

  return { ...state, expand };
}
