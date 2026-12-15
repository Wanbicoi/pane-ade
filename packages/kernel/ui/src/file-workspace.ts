import { paneSurfaceKind } from "@pane-ade/core";
import { shellWorkspaceId } from "./shell-workspace.ts";
import type { ClientState } from "./store.ts";
import type { Pane } from "./types.ts";
import { useClientState } from "./use-client.ts";

// @unit ui.file-workspace-id Name the workspace a pane's files belong to
// A pane on a workspace's surface reads that workspace's files. A pane on any other
// surface (the dock's) runs in the workspace the shell works in, so its files are that
// workspace's. Null when there is no workspace to read from.
/** @public Exercised by the tests; panes read it through `useFileWorkspaceId`. */
export function fileWorkspaceId(
  state: Pick<
    ClientState,
    "surfaces" | "shellMode" | "mobileDevice" | "workspaces" | "activeWorkspaceId"
  >,
  pane: Pick<Pane, "surfaceId">,
): string | null {
  return paneSurfaceKind(state.surfaces, pane) === "workspace"
    ? pane.surfaceId
    : shellWorkspaceId(state);
}

// @unit ui.use-file-workspace-id Read the workspace a pane's files belong to
export function useFileWorkspaceId(pane: Pane): string | null {
  // @call ui.file-workspace-id Name the pane's workspace
  return useClientState((state) => fileWorkspaceId(state, pane));
}
