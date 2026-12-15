import type { PaneHeader } from "@pane-ade/sdk/client";
import type { Pane } from "@pane-ade/ui";

// @unit terminal.pane-list-header The terminal panes list's title in its pane header
export function listHeader(pane: Pane): PaneHeader | undefined {
  if (pane.type !== "panes") return undefined;
  return { title: "terminal panes" };
}
