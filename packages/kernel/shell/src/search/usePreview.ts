import type { SearchResult } from "@pane-ade/sdk/client";
import { type HighlightRun, highlightLines } from "@pane-ade/ui";
import { useEffect, useRef, useState } from "react";

const LINES_BEFORE = 12;
const LINES_AFTER = 40;
const DEBOUNCE_MS = 80;
const BINARY_PROBE_CHARS = 4096;

export type PreviewTarget = NonNullable<SearchResult["preview"]>;

export type PreviewModel =
  | { status: "none" | "loading" | "error" | "binary" }
  | {
      status: "ready";
      lines: { number: number; text: string; runs?: HighlightRun[] }[];
      marked: number | undefined;
    };

function windowOf(
  text: string,
  line: number | undefined,
  coloured: HighlightRun[][] | undefined,
): Extract<PreviewModel, { status: "ready" }> {
  const all = text.split("\n");
  const first = line === undefined ? 1 : Math.max(1, line - LINES_BEFORE);
  const last = Math.min(all.length, (line ?? 1) + LINES_AFTER);
  const lines = [];
  for (let number = first; number <= last; number++) {
    const runs = coloured?.[number - 1];
    lines.push({ number, text: all[number - 1] ?? "", ...(runs ? { runs } : {}) });
  }
  return { status: "ready", lines, marked: line };
}

// @unit client.search-use-preview Load the selected result's text for the preview
// Keyed on the target's key, so moving between matches of one file re-slices the
// loaded text instead of loading it again; cleanup aborts a stale response. The
// provider says how to load, so the shell knows no endpoint.
export function usePreview(target: PreviewTarget | undefined): PreviewModel {
  const key = target?.key;
  const line = target?.line;
  const [loaded, setLoaded] = useState<{ key: string; text: string } | "error" | undefined>();
  // NOTE: The rows are new objects each render; the load for the current key is read when it fires.
  const load = useRef(target?.load);
  load.current = target?.load;

  useEffect(() => {
    if (key === undefined) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      load
        .current?.(controller.signal)
        .then((text) => {
          if (!controller.signal.aborted) setLoaded({ key, text });
        })
        .catch(() => {
          if (!controller.signal.aborted) setLoaded("error");
        });
    }, DEBOUNCE_MS);
    return () => {
      controller.abort();
      clearTimeout(timeout);
    };
  }, [key]);

  const text =
    loaded === undefined || loaded === "error" || loaded.key !== key ? undefined : loaded.text;
  const path = target?.path;
  const [coloured, setColoured] = useState<{ key: string; lines: HighlightRun[][] } | undefined>();

  useEffect(() => {
    if (key === undefined || text === undefined || path === undefined) return;
    let stale = false;
    // @call ui.highlight-lines Colour the lines by syntax
    highlightLines(path, text)
      .then((lines) => {
        if (!stale && lines !== undefined) setColoured({ key, lines });
      })
      // NOTE: Plain text is the fallback, so the failure is logged, not toasted (docs/errors.md).
      .catch((error: unknown) => console.warn("search preview: could not colour", error));
    return () => {
      stale = true;
    };
  }, [key, path, text]);

  if (key === undefined) return { status: "none" };
  if (loaded === "error") return { status: "error" };
  if (text === undefined) return { status: "loading" };
  if (text.slice(0, BINARY_PROBE_CHARS).includes("\0")) return { status: "binary" };
  return windowOf(text, line, coloured?.key === key ? coloured.lines : undefined);
}
