import { type Pane, usePaneHandlers } from "@pane-ade/ui";
import type { ReactElement } from "react";
import { ExplorerPaneView } from "./ExplorerPaneView.tsx";
import { useExplorerPane } from "./useExplorerPane.ts";

interface ExplorerPaneProps {
  pane: Pane;
}

// @unit explorer.pane Render the explorer pane
// The model hook owns the tree, focus and change-mode state; the view
// is a pure projection of it. Clicking a directory toggles it, clicking a
// file retargets the focused editor pane without stealing focus, and arrow
// keys move a roving focus over the visible rows. The follow toggle reveals
// the focused editor pane's file in the tree without moving keyboard focus.
export function ExplorerPane({ pane }: ExplorerPaneProps): ReactElement {
  // @call explorer.pane-model Own the tree, focus and change-mode state
  const model = useExplorerPane(pane);
  // The header's buttons call these by name.
  usePaneHandlers(pane.id, {
    refresh: model.onRefresh,
    clearRange: model.onClearRange,
    toggleChanges: model.onToggleChanges,
    toggleFollow: model.onToggleFollow,
    toggleHidden: model.onToggleHidden,
  });
  // @call explorer.pane-view Render the toolbar, tree and change rows
  return <ExplorerPaneView model={model} />;
}
