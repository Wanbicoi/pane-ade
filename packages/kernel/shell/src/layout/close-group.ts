import { type Tab, tabPanes } from "@pane-ade/core";
import { clientState, closePanes, type useClient } from "@pane-ade/ui";

type ClientHandle = ReturnType<typeof useClient>;
type StoreState = ReturnType<typeof clientState>;

// The panes among `paneIds` whose type can be closed
function closablePanes(
  paneIds: readonly string[],
  state: StoreState,
  client: ClientHandle,
): string[] {
  return paneIds.filter((paneId) => {
    const pane =
      state.panes.find((p) => p.id === paneId) ?? state.surfacePanes.find((p) => p.id === paneId);
    return !(pane && client.panes[pane.type]?.traits?.closable === false);
  });
}

// The panes a tab closes: its own pane, or every pane a layout tab holds, minus those whose type cannot be closed
export function closableTabPanes(tab: Tab, state: StoreState, client: ClientHandle): string[] {
  return closablePanes(tabPanes(tab), state, client);
}

// @unit client.close-group Close a tab group: every tab it holds, layout tabs included
// A pane whose type cannot be closed stays. The close names the pane focus returns to, as any close does.
export function closeGroup(tabs: readonly Tab[], client: ClientHandle): void {
  // @call client.close-group-panes Close the panes of every tab
  closeGroupPanes(tabs.flatMap(tabPanes), client);
}

// @unit client.close-group-panes Close the panes of a tab group or surface together
function closeGroupPanes(paneIds: readonly string[], client: ClientHandle): void {
  const ids = closablePanes(paneIds, clientState(), client);
  if (ids.length === 0) return;
  // @call ui.close-panes Close them together and show the pane focus returns to
  closePanes(ids);
}
