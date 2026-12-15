import type { PaneSelection } from "@pane-ade/core";
import type { SelectionReader } from "@pane-ade/sdk/client";
import { useCallback, useEffect, useRef } from "react";
import { clientState } from "./active.ts";
import { findPane } from "./find-pane.ts";
import { getRuntime } from "./runtime.ts";
import { useClient } from "./use-client.ts";

// @unit ui.selection-source A pane says how to read what is selected in it
// For a view whose selection the browser does not see (one drawn on a canvas, or
// kept in a widget's own state), or that knows more than the text (a file and its lines).
// The reader is registered while the view is mounted, so a closed view reads nothing.
// The returned function tells the shell the selection changed; it is stable, so a
// view may subscribe with it in an effect.
export function useSelectionSource(paneId: string, read: SelectionReader): () => void {
  const { selection } = useClient();
  const latest = useRef(read);
  latest.current = read;
  // @call ui.create-selection-registry Register the reader with the runtime
  useEffect(() => selection.register(paneId, () => latest.current()), [selection, paneId]);
  // Stable per pane id (RC-12): views pass it to a widget's own change subscription.
  return useCallback(() => selection.changed(paneId), [selection, paneId]);
}

// @unit ui.read-selection Read what is selected in a pane
// The pane's own reader first; else the text the browser has selected inside
// the pane, cited by the pane's title.
export function readSelection(paneId: string): PaneSelection | undefined {
  const own = getRuntime().selection.read(paneId);
  if (own !== undefined) return own;
  // @call ui.read-dom-selection Fall back to the browser's selection inside the pane
  return domSelectionIn(paneId);
}

/** The browser's selection when it holds text and lies wholly inside `container`. */
export interface SelectedRange {
  text: string;
  range: Range;
}

// @unit ui.selected-range Read the text the browser has selected inside an element
// For a view's own reader: it gets the text and the range, and works out the
// rest (a file, its lines) from where the range starts and ends. A blank
// selection, or one that reaches outside the element, reads as nothing.
export function selectedRangeIn(container: Element): SelectedRange | undefined {
  const selection = document.getSelection();
  if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return undefined;
  const range = selection.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) return undefined;
  const text = selection.toString();
  return text.trim() === "" ? undefined : { text, range };
}

// @unit ui.read-dom-selection Read the browser's selected text inside a pane
function domSelectionIn(paneId: string): PaneSelection | undefined {
  const host = document.querySelector(`[data-pane-host="${CSS.escape(paneId)}"]`);
  // @call ui.selected-range Read the text selected inside the pane
  const selected = host === null ? undefined : selectedRangeIn(host);
  if (selected === undefined) return undefined;
  const pane = findPane(clientState(), paneId);
  const title = pane === undefined ? paneId : getRuntime().paneTitle(pane);
  return { text: selected.text, cite: `pane "${title}"` };
}

/** The pane whose view holds the browser's current selection, if any. */
export function paneOfDomSelection(): string | undefined {
  const node = document.getSelection()?.anchorNode;
  const element = node instanceof Element ? node : node?.parentElement;
  return element?.closest("[data-pane-host]")?.getAttribute("data-pane-host") ?? undefined;
}
