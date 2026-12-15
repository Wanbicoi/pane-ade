import { paneClient } from "@pane-ade/ui";
import type { TaskCommand, TaskSession, TaskSourceResult } from "../shared/index.ts";
import type { methods } from "../shared/methods.ts";

/** The pane's id: its server methods are reached through it. */
export const PANE = "tasks";

// Calls are typed by the schemas in `shared/methods.ts` (a type-only import).
const api = paneClient<typeof methods>(PANE);

/** What each source of a workspace can run. */
export function listTasks(workspaceId: string): Promise<TaskSourceResult[]> {
  return api.call("list", { workspaceId });
}

/** The command that runs one task, resolved on the workspace's host. */
export function taskCommand(
  workspaceId: string,
  source: string,
  task: string,
): Promise<TaskCommand> {
  return api.call("command", { workspaceId, source, task });
}

/** The terminal session of every pane. */
export function taskSessions(): Promise<TaskSession[]> {
  return api.call("sessions");
}

/** Restart a finished run's terminal in place. */
export function restartRun(paneId: string): Promise<boolean> {
  return api.call("restart", { paneId });
}
