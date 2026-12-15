import { parsePaneConfig } from "@pane-ade/sdk";
import type { PaneHeader, PaneHeaderAction } from "@pane-ade/sdk/client";
import { type Pane, runPaneHandler, useClientState, useFileWorkspaceId } from "@pane-ade/ui";
import { explorerPaneDefinition } from "../shared/index.ts";
import { useExplorerState } from "./state.ts";
import { explorerFlags, shownWorkspace } from "./useExplorerPane.ts";

// @unit explorer.pane-explorer-header The explorer's title, range, refresh and toggle buttons in its pane header
// The toggles show their state as checked items. Changes-only is offered only when no range is set.
export function useExplorerHeader(pane: Pane): PaneHeader | undefined {
  const state = useExplorerState((s) => s.panes[pane.id]);
  const configured =
    pane.type === "explorer" ? parsePaneConfig(explorerPaneDefinition, pane.config) : undefined;
  const paneWorkspaceId = useFileWorkspaceId(pane);
  const workspace = useClientState((s) =>
    s.workspaces.find((w) => w.id === (configured?.workspaceId ?? paneWorkspaceId)),
  );
  if (pane.type !== "explorer") return undefined;
  const { range, changesOnly, followEditor, showHidden } = explorerFlags(state);
  const actions: PaneHeaderAction[] = [];
  if (range !== undefined) {
    actions.push({
      id: "leave-range",
      label: "Leave the range",
      icon: "x",
      // @call ui.trpc-send Drop the range from the pane's config
      onSelect: () => runPaneHandler(pane.id, "clearRange"),
    });
  }
  actions.push({
    id: "refresh",
    label: "Refresh",
    icon: "refresh-cw",
    // @call explorer.refresh-pane Reload the tree
    onSelect: () => runPaneHandler(pane.id, "refresh"),
  });
  if (range === undefined) {
    actions.push({
      id: "changes-only",
      label: "Changed files only",
      icon: changesOnly ? "file-diff" : "files",
      checked: changesOnly,
      // @call explorer.toggle-changes Show only git-changed files
      onSelect: () => runPaneHandler(pane.id, "toggleChanges"),
    });
  }
  actions.push(
    {
      id: "follow-editor",
      label: "Follow the editor file",
      icon: followEditor ? "locate-fixed" : "locate-off",
      checked: followEditor,
      // @call explorer.toggle-follow Follow the focused editor's file
      onSelect: () => runPaneHandler(pane.id, "toggleFollow"),
    },
    {
      id: "show-hidden",
      label: "Show hidden files",
      icon: showHidden ? "eye" : "eye-off",
      checked: showHidden,
      // @call explorer.toggle-hidden Show or hide dot files
      onSelect: () => runPaneHandler(pane.id, "toggleHidden"),
    },
  );
  return {
    title: shownWorkspace(workspace, configured?.root ?? undefined)?.name ?? "explorer",
    actions,
  };
}
