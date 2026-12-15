import { errorMessage } from "@pane-ade/sdk";
import { clientState, shellWorkspaceId } from "@pane-ade/ui";
import { listTasks, taskSessions } from "./api.ts";
import { joinRuns } from "./runs.ts";
import { useTasksState } from "./state.ts";

function currentWorkspaceId(): string | undefined {
  return shellWorkspaceId(clientState()) ?? undefined;
}

/**
 * Reload the task runs of the workspace the shell works in: its task panes joined with their
 * sessions. A reply for a workspace that is no longer the current one is dropped, so a slow
 * request cannot overwrite the list of the workspace the user moved to.
 */
export function refreshRuns(): void {
  const workspaceId = currentWorkspaceId();
  if (workspaceId === undefined) return;
  taskSessions()
    .then((sessions) => {
      if (currentWorkspaceId() !== workspaceId) return;
      const panes = clientState().panes.filter((pane) => pane.surfaceId === workspaceId);
      useTasksState.getState().setRuns(workspaceId, joinRuns(panes, sessions));
    })
    .catch((error: unknown) => useTasksState.getState().setError(errorMessage(error)));
}

/** Reload what the current workspace can run. */
export function refreshAvailable(): void {
  const workspaceId = currentWorkspaceId();
  if (workspaceId === undefined) return;
  listTasks(workspaceId)
    .then((available) => {
      if (currentWorkspaceId() === workspaceId) {
        useTasksState.getState().setAvailable(workspaceId, available);
      }
    })
    .catch((error: unknown) => useTasksState.getState().setError(errorMessage(error)));
}
