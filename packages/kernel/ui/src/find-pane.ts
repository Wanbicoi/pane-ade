import type { ClientState } from "./store.ts";
import type { Pane } from "./types.ts";

// @unit ui.find-pane Find a pane by id on any surface the client knows
// The active workspace's panes, then the dock's, then any other workspace the
// client has heard from. A mobile view shows a pane of any workspace by id, so
// a host must not stop at the active one.
export function findPane(
  state: Pick<ClientState, "panes" | "surfacePanes" | "panesByWorkspace">,
  paneId: string,
): Pane | undefined {
  const byId = (pane: Pane) => pane.id === paneId;
  return (
    state.panes.find(byId) ??
    state.surfacePanes.find(byId) ??
    Object.values(state.panesByWorkspace).flat().find(byId)
  );
}
