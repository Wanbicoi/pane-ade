import { parsePaneConfig } from "@pane-ade/sdk";
import type { PaneHeader } from "@pane-ade/sdk/client";
import { type Pane, useFileWorkspaceId } from "@pane-ade/ui";
import { diffPaneDefinition, reviewPaneDefinition } from "../shared/index.ts";
import { diffViewActions } from "./diff-view-actions.ts";
import { diffViewSettings } from "./diff-view-settings.ts";

// @unit git.diff-pane-header The diff's view buttons in its pane header
export function diffHeader(pane: Pane): PaneHeader | undefined {
  if (pane.type !== "diff") return undefined;
  const config = parsePaneConfig(diffPaneDefinition, pane.config);
  return {
    // @call git.diff-view-buttons Render reload, change, whitespace, layout and wrap
    actions: diffViewActions(pane.id, diffViewSettings(pane.id, config), { changes: true }),
  };
}

// @unit git.review-header The review's view buttons in its pane header
// A review without a workspace or a range has no body to act on, so it has no buttons.
export function useReviewHeader(pane: Pane): PaneHeader | undefined {
  const paneWorkspaceId = useFileWorkspaceId(pane);
  if (pane.type !== "review") return undefined;
  const config = parsePaneConfig(reviewPaneDefinition, pane.config);
  const workspaceId = config.workspaceId ?? paneWorkspaceId;
  if (!workspaceId || !config.range) return undefined;
  return {
    // @call git.diff-view-buttons Render reload, whitespace, layout and wrap
    actions: diffViewActions(pane.id, diffViewSettings(pane.id, config), { changes: false }),
  };
}
