import { Button, Icon, List, ListItem, ListItemButton } from "@pane-ade/ui";
import type { ReactElement } from "react";
import type { TaskRun } from "../shared/index.ts";
import type { TasksViewState } from "./view-state.ts";

interface Props {
  /** The body state: loading, failed, empty or the runs. */
  state: TasksViewState;
  onBrowse(): void;
  onFocus(run: TaskRun): void;
  onRerun(run: TaskRun): void;
  onDispose(run: TaskRun): void;
}

function statusLabel(run: TaskRun): string {
  switch (run.state) {
    case "running":
      return "running";
    case "idle":
      return "not started";
    case "exited":
      return run.exitCode === 0
        ? "done"
        : `failed${run.exitCode === undefined ? "" : ` (${run.exitCode})`}`;
    default: {
      const unreachable: never = run.state;
      return unreachable;
    }
  }
}

// One row per run, newest first: its state, its source and name, and a
// rerun and dispose buttons. Clicking the row shows its terminal. The toolbar button opens
// search scoped to every task the workspace can run.
export function TasksPaneView({
  state,
  onBrowse,
  onFocus,
  onRerun,
  onDispose,
}: Props): ReactElement {
  return (
    <div data-pane-ade-slot="tasks-pane">
      <div data-pane-ade-slot="tasks-toolbar">
        <Button variant="outline" size="xs" onClick={onBrowse}>
          <Icon name="plus" /> run task
        </Button>
      </div>
      <TasksBody state={state} onFocus={onFocus} onRerun={onRerun} onDispose={onDispose} />
    </div>
  );
}

interface TasksBodyProps {
  state: TasksViewState;
  onFocus(run: TaskRun): void;
  onRerun(run: TaskRun): void;
  onDispose(run: TaskRun): void;
}

function TasksBody({ state, onFocus, onRerun, onDispose }: TasksBodyProps) {
  if (state.kind === "loading") {
    return <p data-pane-ade-slot="tasks-loading">Loading tasks…</p>;
  }
  if (state.kind === "error") {
    return (
      <p data-pane-ade-slot="tasks-error" role="alert">
        {state.message}
      </p>
    );
  }
  if (state.kind === "empty") {
    return <p data-pane-ade-slot="tasks-empty">No tasks run yet.</p>;
  }
  return (
    <List>
      {state.runs.map((run) => (
        <ListItem
          key={run.paneId}
          data-state={run.state}
          data-outcome={
            run.state === "exited" ? (run.exitCode === 0 ? "done" : "failed") : undefined
          }
        >
          <ListItemButton
            aria-label={`Show ${run.source} ${run.name}`}
            onClick={() => onFocus(run)}
          >
            <span data-pane-ade-slot="tasks-state-dot" data-state={run.state} />
            <span data-pane-ade-slot="tasks-name">{run.name}</span>
            <span data-pane-ade-slot="tasks-source">{run.source}</span>
            <span data-pane-ade-slot="tasks-status">{statusLabel(run)}</span>
          </ListItemButton>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Run ${run.source} ${run.name} again`}
            disabled={run.state === "running"}
            onClick={() => onRerun(run)}
          >
            <Icon name="rotate-ccw" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Dispose ${run.source} ${run.name}`}
            onClick={() => onDispose(run)}
          >
            <Icon name="trash-2" />
          </Button>
        </ListItem>
      ))}
    </List>
  );
}
