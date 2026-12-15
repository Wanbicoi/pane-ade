import { syntaxHighlighting } from "@codemirror/language";
import { goToNextChunk, goToPreviousChunk, MergeView, unifiedMergeView } from "@codemirror/merge";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { errorMessage } from "@pane-ade/sdk";
import { loadLanguage, syntaxStyle } from "@pane-ade/ui";
import { minimalSetup } from "codemirror";
import { type RefObject, useEffect, useRef, useState } from "react";
import type { DiffLayout, FileDiff } from "../shared/index.ts";
import { readDiff } from "./api.ts";
import { diffIgnoringWhitespace } from "./ignore-whitespace.ts";
import { diffTheme } from "./theme.ts";

export type DiffStatus =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; diff: FileDiff };

interface FileDiffState {
  status: DiffStatus;
  hostRef: RefObject<HTMLDivElement | null>;
  /** Read both sides again, keeping what is shown until they arrive. */
  reload: () => void;
  /** Move to the previous or next change and scroll it into view. */
  goToChange: (direction: "previous" | "next") => void;
}

/** What one diff shows and how: the file, the sides it is read against, and how it is drawn. */
interface FileDiffOptions {
  workspaceId: string | null;
  path: string | null;
  range?: string | null;
  /** The checkout the path belongs to; null reads the workspace folder. */
  root?: string | null;
  /** Wrap long lines instead of scrolling sideways. */
  wrap?: boolean;
  /** A file read as the base side instead of git; null compares with HEAD or the range. */
  against?: string | null;
  /** One merge column, or the base and current sides in two columns. */
  layout?: DiffLayout;
  /** Treat lines that differ only in whitespace as unchanged. */
  ignoreWhitespace?: boolean;
}

function sameDiff(a: DiffStatus, b: DiffStatus): boolean {
  return (
    a.kind === "ready" &&
    b.kind === "ready" &&
    a.diff.status === b.diff.status &&
    a.diff.base === b.diff.base &&
    a.diff.current === b.diff.current
  );
}

interface MountOptions {
  layout: DiffLayout;
  ignoreWhitespace: boolean;
  columnExtensions: Extension[];
}

interface MountedDiff {
  views: EditorView[];
  destroy: () => void;
}

// @unit git.mount-merge-view Mount a diff's two sides in one merge column or in two
// Every column takes the same read-only extensions, so the theme, grammar and
// wrap setting apply to both sides of a split.
function mountDiff(
  parent: HTMLElement,
  diff: FileDiff,
  { layout, ignoreWhitespace, columnExtensions }: MountOptions,
): MountedDiff {
  const collapseUnchanged = { margin: 3, minSize: 6 };
  const diffConfig = ignoreWhitespace ? { override: diffIgnoringWhitespace } : undefined;
  if (layout === "split") {
    const merge = new MergeView({
      parent,
      a: { doc: diff.base ?? "", extensions: columnExtensions },
      b: { doc: diff.current ?? "", extensions: columnExtensions },
      highlightChanges: true,
      gutter: true,
      collapseUnchanged,
      diffConfig,
    });
    return { views: [merge.a, merge.b], destroy: () => merge.destroy() };
  }
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: diff.current ?? "",
      extensions: [
        ...columnExtensions,
        unifiedMergeView({
          original: diff.base ?? "",
          highlightChanges: true,
          gutter: true,
          mergeControls: false,
          collapseUnchanged,
          diffConfig,
        }),
      ],
    }),
  });
  return { views: [view], destroy: () => view.destroy() };
}

// @unit git.use-file-diff Load one file's diff and mount it as a read-only merge view
// Loads the base and current sides together, then renders them with
// CodeMirror's merge view, in one column or two and with or without whitespace
// differences, so changes can be scrolled and read. The one-file pane draws
// its diff this way; the review draws patches instead.
// A reload keeps the diff on screen and its scroll position, and replaces it only
// when a side really changed.
export function useFileDiff({
  workspaceId,
  path,
  range = null,
  root = null,
  wrap = false,
  against = null,
  layout = "unified",
  ignoreWhitespace = false,
}: FileDiffOptions): FileDiffState {
  const hostRef = useRef<HTMLDivElement>(null);
  const languageComp = useRef(new Compartment());
  const wrapComp = useRef(new Compartment());
  const viewsRef = useRef<EditorView[]>([]);
  const scrollRef = useRef<{ key: string; top: number } | null>(null);
  const loadedKey = useRef<string | null>(null);
  const wrapRef = useRef(wrap);
  wrapRef.current = wrap;
  const [tick, setTick] = useState(0);
  const [status, setStatus] = useState<DiffStatus>(() =>
    path && workspaceId ? { kind: "loading" } : { kind: "idle" },
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: `tick` re-reads the same diff
  useEffect(() => {
    if (!path || !workspaceId) {
      loadedKey.current = null;
      setStatus({ kind: "idle" });
      return undefined;
    }
    let cancelled = false;
    // Only a different diff shows the loading state; a reload of the same one keeps what is drawn.
    const key = JSON.stringify([path, workspaceId, range, root, against]);
    if (loadedKey.current !== key) setStatus({ kind: "loading" });
    loadedKey.current = key;
    const settle = (next: DiffStatus): void => {
      if (!cancelled) setStatus((current) => (sameDiff(current, next) ? current : next));
    };
    // @call git.read-diff Load both sides of the file
    readDiff(workspaceId, path, range ?? undefined, root ?? undefined, against ?? undefined)
      .then((diff) => settle({ kind: "ready", diff }))
      .catch((reason: unknown) => settle({ kind: "error", message: errorMessage(reason) }));
    return () => {
      cancelled = true;
    };
    // `tick` re-reads the same diff.
  }, [path, workspaceId, range, root, against, tick]);

  useEffect(() => {
    if (!hostRef.current || status.kind !== "ready" || status.diff.status !== "ok") {
      return undefined;
    }
    const diff = status.diff;
    // @call git.mount-merge-view Mount the diff as one column or two
    const { views, destroy } = mountDiff(hostRef.current, diff, {
      layout,
      ignoreWhitespace,
      columnExtensions: [
        minimalSetup,
        diffTheme(),
        syntaxHighlighting(syntaxStyle),
        languageComp.current.of([]),
        wrapComp.current.of(wrapRef.current ? EditorView.lineWrapping : []),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
      ],
    });
    viewsRef.current = views;
    // The same file in the same layout comes back where the reader was.
    const scrollKey = `${path}\u0000${layout}`;
    const saved = scrollRef.current;
    const first = views[0];
    if (saved && saved.key === scrollKey && first) first.scrollDOM.scrollTop = saved.top;
    let cancelled = false;
    // @call ui.load-language Highlight by the file's language
    const pending = loadLanguage(path);
    pending?.then((language) => {
      if (cancelled) return;
      for (const view of views) {
        view.dispatch({ effects: languageComp.current.reconfigure(language) });
      }
    });
    return () => {
      cancelled = true;
      if (first) scrollRef.current = { key: scrollKey, top: first.scrollDOM.scrollTop };
      viewsRef.current = [];
      destroy();
    };
  }, [status, path, layout, ignoreWhitespace]);

  // @unit git.apply-wrap Wrap long lines in the diff when asked
  useEffect(() => {
    for (const view of viewsRef.current) {
      view.dispatch({
        effects: wrapComp.current.reconfigure(wrap ? EditorView.lineWrapping : []),
      });
    }
  }, [wrap]);

  // @unit git.go-to-change Move to the previous or next change of the diff
  // A split moves the right-hand editor, the side that is read; the other follows its chunks.
  const goToChange = (direction: "previous" | "next"): void => {
    const view = viewsRef.current.at(-1);
    if (!view) return;
    const move = direction === "next" ? goToNextChunk : goToPreviousChunk;
    move({ state: view.state, dispatch: view.dispatch });
  };

  return {
    status,
    hostRef,
    reload: () => setTick((count) => count + 1),
    goToChange,
  };
}
