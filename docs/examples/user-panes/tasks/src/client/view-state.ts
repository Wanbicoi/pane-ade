import type { TaskRun } from "../shared/index.ts";

/**
 * The tasks pane body has exactly one state: no workspace loaded yet, a failed request, no runs,
 * or the runs. The toolbar stays outside it.
 */
export type TasksViewState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "empty" }
  | { kind: "ready"; runs: TaskRun[] };

interface TasksStateInput {
  workspaceId: string | undefined;
  runs: TaskRun[];
  error: string | undefined;
}

/** Pick the tasks pane body state from the pane state. */
export function tasksViewState({ workspaceId, runs, error }: TasksStateInput): TasksViewState {
  if (error !== undefined) return { kind: "error", message: error };
  if (workspaceId === undefined) return { kind: "loading" };
  if (runs.length === 0) return { kind: "empty" };
  return { kind: "ready", runs };
}
