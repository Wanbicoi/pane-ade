import { shellWorkspaceId } from "./shell-workspace.ts";
import { useClientState } from "./use-client.ts";

// @unit ui.use-shell-workspace-id Read the workspace this device's shell works in
// A pane that needs "the current workspace" reads this, never the server's
// active workspace: the phone works in a workspace of its own.
export function useShellWorkspaceId(): string | null {
  return useClientState(shellWorkspaceId);
}
