import type { ClientState } from "./store.ts";

// @unit ui.phone-workspace The workspace this device's mobile view looks at
// The one the phone picked while it still exists, else the active workspace.
export function phoneWorkspaceId(
  state: Pick<ClientState, "mobileDevice" | "workspaces" | "activeWorkspaceId">,
): string | null {
  const picked = state.mobileDevice.workspaceId;
  return picked !== null && state.workspaces.some((workspace) => workspace.id === picked)
    ? picked
    : state.activeWorkspaceId;
}

// @unit ui.shell-workspace The workspace this device's shell works in
// The phone's own workspace while the shell is the mobile view, the active
// workspace otherwise. Panes that belong to no workspace (the dock's) read and
// search the files of this one.
export function shellWorkspaceId(
  state: Pick<ClientState, "shellMode" | "mobileDevice" | "workspaces" | "activeWorkspaceId">,
): string | null {
  return state.shellMode === "mobile" ? phoneWorkspaceId(state) : state.activeWorkspaceId;
}
