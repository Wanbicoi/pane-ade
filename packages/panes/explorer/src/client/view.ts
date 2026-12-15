import { clientState, setPaneView, usePaneView } from "@pane-ade/ui";
import { useMemo } from "react";

export interface ExplorerView {
  expanded: string[];
  focus: string | null;
}

const ROOT_ONLY: readonly string[] = [""];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// @unit explorer.parse-view Read the open folders and focused row out of a stored view
// A stored view crossed the wire and may come from an older pane, so it is read
// defensively: anything unreadable shows the root only, and the root is always open.
/** @public Exercised by the tests. */
export function parseExplorerView(raw: unknown): ExplorerView {
  if (!isRecord(raw)) return { expanded: [...ROOT_ONLY], focus: null };
  const listed = Array.isArray(raw.expanded)
    ? raw.expanded.filter((path): path is string => typeof path === "string")
    : [];
  return {
    expanded: listed.includes("") ? listed : ["", ...listed],
    focus: typeof raw.focus === "string" ? raw.focus : null,
  };
}

// @unit explorer.read-view Read the pane's view from the client store
export function readExplorerView(paneId: string): ExplorerView {
  return parseExplorerView(clientState().views[paneId]?.view);
}

// @unit explorer.write-view Record a change to the pane's view
// The store owns the view, so the open folders and the focus survive the pane and
// reach other clients; a restore writes the same record back.
export function writeExplorerView(paneId: string, patch: Partial<ExplorerView>): void {
  // @call ui.set-pane-view Record where the explorer is looking
  setPaneView(paneId, { ...readExplorerView(paneId), ...patch });
}

// @unit explorer.use-view Read the pane's view and when a restore last put it there
export function useExplorerView(paneId: string): ExplorerView & { restoredAt?: number } {
  const value = usePaneView(paneId);
  // NOTE: `view.expanded` is an effect dependency of the pane: it must keep its identity until the view changes.
  return useMemo(
    () => ({
      ...parseExplorerView(value?.view),
      ...(value?.restoredAt !== undefined ? { restoredAt: value.restoredAt } : {}),
    }),
    [value],
  );
}
