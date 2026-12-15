import { type ClientState, type Pane, shellWorkspaceId } from "@pane-ade/ui";

/** The pane by id when it is open here: in the shell's workspace, the dock or a float, so focusing it switches nothing. */
export function openHere(state: ClientState, paneId: string): Pane | undefined {
  const workspaceId = shellWorkspaceId(state);
  const here = workspaceId ? (state.panesByWorkspace[workspaceId] ?? []) : [];
  return [...here, ...state.surfacePanes].find((candidate) => candidate.id === paneId);
}

/**
 * NOTE: The pane by id when it is open on the desktop: in a workspace the client has heard from,
 * or in the dock. A pane of the mobile scope is never one, so the mobile view's own history
 * handles it.
 */
export function openPane(
  state: Pick<ClientState, "panesByWorkspace" | "surfacePanes">,
  paneId: string,
): Pane | undefined {
  const known = [...Object.values(state.panesByWorkspace).flat(), ...state.surfacePanes];
  return known.find((candidate) => candidate.id === paneId);
}
