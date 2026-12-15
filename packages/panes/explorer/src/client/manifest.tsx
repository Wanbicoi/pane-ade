import type { ClientManifest, PaneView } from "@pane-ade/sdk/client";
import { workbench } from "@pane-ade/ui";
import { explorerChangedSchema, explorerManifest } from "../shared/index.ts";
import { ExplorerPane } from "./ExplorerPane.tsx";
import { useExplorerHeader } from "./explorer-header.ts";
import { openExplorerFolder } from "./open-folder.ts";
import { reviewChanges } from "./review-command.ts";
import { useExplorerState } from "./state.ts";

// @unit explorer.pane-explorer Explorer pane #pane
const explorerView: PaneView = {
  icon: "files",
  title: () => "explorer",
  // @call explorer.pane Show the tree and change rows
  // @call explorer.load-on-open Open the workspace tree at its root
  // @call explorer.toggle-row-dir Expand or collapse a folder
  // @call explorer.activate-row Open a file from the tree, or its diff in change mode
  // @call explorer.key-down Move through rows with the arrow keys
  // @call explorer.collapse-to-depth Collapse every folder below a level
  // @call explorer.toggle-hidden Show or hide dot files
  // @call explorer.toggle-changes Show only git-changed files
  // @call explorer.toggle-follow Follow the focused editor's file
  // @call explorer.follow-editor Reveal the focused editor's file in the tree
  // @call explorer.follow-review Highlight the file a review of the range is scrolled to
  // @call explorer.refresh-pane Refresh the tree
  // @call explorer.reload-dir Retry a folder that failed to list
  // @call explorer.refresh-on-window-focus Reload when the window regains focus
  // @call explorer.poll-status Poll the branch status while the pane is open
  // @call explorer.poll-changes Poll the changed files while changes mode is on
  // @call explorer.wire-pushes Watch the shown folders on the server
  // @call explorer.receive-changes See files change on disk
  // @call explorer.drop-on-close Forget the tree when the pane closes
  // @call explorer.close-pane Stop watching the folders of a closed pane
  // @call explorer.create-router Serve listing, changes and watch over tRPC
  // @call explorer.pane-explorer-header Show the title, range and buttons in the pane header
  // @call explorer.pane-explorer-commands Commands
  View: ({ pane }) => <ExplorerPane pane={pane} />,
};

// @unit explorer.client Contribute the explorer pane
// Owns the lazy directory listings, the expanded tree state, and the
// change subscription that refetches directories the watcher reports.
function defineExplorerManifest(): ClientManifest {
  // @unit explorer.pane-explorer-commands Commands
  const commandHandlers = {
    // @call explorer.new-pane pane.newExplorer — New explorer pane
    // @unit explorer.new-pane Create an explorer pane
    "pane.newExplorer": () => {
      // @call ui.open Create another tree pane
      void workbench.open({ target: { kind: "pane", type: "explorer" }, duplicate: true });
    },
    // @call explorer.open-folder explorer.open — Open explorer, on the folder a link names
    "explorer.open": openExplorerFolder,
    // @call explorer.review-command explorer.review — Review changes since a git revision
    "explorer.review": () => {
      void reviewChanges();
    },
  };
  return {
    ...explorerManifest,
    requires: ["git"],
    views: { explorer: explorerView },
    paneHeader: { explorer: useExplorerHeader },
    commandHandlers,
    activate(ctx) {
      // @unit explorer.receive-changes Refetch the folders the server reported as changed
      ctx.onPush("explorer.changed", explorerChangedSchema, (changed) => {
        // @call explorer.apply-changed Refetch the changed folders
        useExplorerState.getState().changed(changed.workspaceId, changed.root, changed.paths);
      });
      // @unit explorer.rewatch-on-snapshot Re-publish the watched folders after a reconnect
      ctx.onSnapshot(() => {
        // @call explorer.rewatch-all Re-publish every pane's folders
        useExplorerState.getState().rewatchAll();
      });
      // @unit explorer.drop-on-close Forget a closed pane's tree
      ctx.onPaneRemoved((paneId) => {
        // @call explorer.drop-pane Drop the pane's listings
        useExplorerState.getState().drop(paneId);
      });
    },
  };
}

export const explorerClientManifest = defineExplorerManifest();
