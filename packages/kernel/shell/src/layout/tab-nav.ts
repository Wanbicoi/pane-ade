type TabOrientation = "horizontal" | "vertical";

// @unit client.tab-index-for-key Map an arrow, Home or End key to the tab to focus
export function tabIndexForKey(
  key: string,
  index: number,
  count: number,
  orientation: TabOrientation,
): number | null {
  if (count === 0) return null;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  const nextKey = orientation === "horizontal" ? "ArrowRight" : "ArrowDown";
  const previousKey = orientation === "horizontal" ? "ArrowLeft" : "ArrowUp";
  if (key === nextKey) return (index + 1) % count;
  if (key === previousKey) return (index - 1 + count) % count;
  return null;
}

// @unit client.pane-tab-id Name the element id of a pane's tab button
export function paneTabId(paneId: string): string {
  return `pane-tab-${paneId}`;
}

// @unit client.pane-panel-id Name the element id of a pane's tab panel
export function panePanelId(paneId: string): string {
  return `pane-panel-${paneId}`;
}
