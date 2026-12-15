import { trpcSend, useShellWorkspaceId, workbench } from "@pane-ade/ui";
import type { ReactElement } from "react";
import type { TaskRun } from "../shared/index.ts";
import { refreshAvailable } from "./refresh.ts";
import { runTask } from "./run-task.ts";
import { TASKS_SEARCH_KIND } from "./search-provider.ts";
import { useTasksState } from "./state.ts";
import { TasksPaneView } from "./TasksPaneView.tsx";
import { tasksViewState } from "./view-state.ts";

/**
 * The list of task runs in the workspace the shell works in. Dispose closes the run's terminal
 * pane. The button refreshes what can run, then opens the search pane scoped to tasks through the
 * `search.open` command, so the pane never names search.
 */
export function TasksPane(): ReactElement {
  const runs = useTasksState((s) => s.runs);
  const error = useTasksState((s) => s.error);
  const workspaceId = useShellWorkspaceId() ?? undefined;

  const onBrowse = (): void => {
    refreshAvailable();
    workbench.runCommand("search.open", { kind: TASKS_SEARCH_KIND });
  };
  const onFocus = (run: TaskRun): void => {
    workbench.focusPane(run.paneId);
  };
  const onRerun = (run: TaskRun): void => {
    if (workspaceId !== undefined) runTask(workspaceId, run.source, run.name);
  };
  // Closing the pane is what kills the process and drops its session.
  const onDispose = (run: TaskRun): void => {
    trpcSend("pane.close", { paneId: run.paneId });
  };

  return (
    <TasksPaneView
      state={tasksViewState({ workspaceId, runs, error })}
      onBrowse={onBrowse}
      onFocus={onFocus}
      onRerun={onRerun}
      onDispose={onDispose}
    />
  );
}
