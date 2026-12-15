import { clientState, reportError, subscribeClient, trpcMutate, workbench } from "@pane-ade/ui";
import { paneTask, TASK_META_KEY, tasksConfigSchema } from "../shared/index.ts";
import { restartRun, taskCommand, taskSessions } from "./api.ts";
import { refreshRuns } from "./refresh.ts";
import { runPanesOf } from "./runs.ts";

// The terminal pane type a run opens; the pane names it by string, so it needs no import.
const TERMINAL = "terminal";

/** What a pick does once the run started, read live from the `tasks` config section. */
function afterRun(): "preview" | "list" {
  const section = clientState().config?.sections.tasks;
  const parsed = tasksConfigSchema.safeParse(section);
  return parsed.success ? parsed.data.afterRun : "preview";
}

const FOCUS_WAIT_MS = 3000;

/**
 * Focus a pane that may not have reached the client store yet: a run's pane can be created a
 * moment before the layout push that announces it arrives, and `focusPane` ignores unknown panes.
 */
function focusWhenPresent(paneId: string): void {
  const present = (): boolean => clientState().panes.some((pane) => pane.id === paneId);
  if (present()) {
    workbench.focusPane(paneId);
    return;
  }
  const stop = subscribeClient(() => {
    if (!present()) return;
    stop();
    clearTimeout(timer);
    workbench.focusPane(paneId);
  });
  const timer = setTimeout(stop, FOCUS_WAIT_MS);
}

/**
 * Start, restart or reuse the terminal of one task. A run is a terminal pane tagged with its task.
 * A task still running reuses its pane; a finished one gets the new command and restarts in place;
 * anything else opens a new terminal pane, as a tab of the newest run when the source asks for tabs.
 */
async function startRun(workspaceId: string, source: string, task: string): Promise<string> {
  const command = await taskCommand(workspaceId, source, task);
  const config = {
    cwd: command.cwd,
    argv: [...command.argv],
    title: `${source}: ${task}`,
    meta: { [TASK_META_KEY]: { source, name: task } },
  };
  const runPanes = runPanesOf(clientState().panes.filter((pane) => pane.surfaceId === workspaceId));
  const existing = runPanes.find((pane) => {
    const run = paneTask(pane);
    return run?.source === source && run.name === task;
  });
  if (existing) {
    const session = (await taskSessions()).find((item) => item.paneId === existing.id);
    if (session?.running === true) return existing.id;
    await trpcMutate("pane.update", { paneId: existing.id, config });
    await restartRun(existing.id);
    return existing.id;
  }
  const newest = runPanes[0];
  const anchor = command.placement === "tab" ? newest : undefined;
  const tab = anchor
    ? await trpcMutate("pane.addTab", { paneId: anchor.id, type: TERMINAL, config })
    : null;
  const pane =
    tab ?? (await trpcMutate("pane.create", { surfaceId: workspaceId, type: TERMINAL, config }));
  return pane.id;
}

/**
 * Run a task, or show the run it already has. With `afterRun: "preview"` the run's terminal then
 * takes focus; with `"list"` focus stays where it was.
 */
export function runTask(workspaceId: string, source: string, task: string): void {
  startRun(workspaceId, source, task)
    .then((paneId) => {
      refreshRuns();
      if (afterRun() === "preview") focusWhenPresent(paneId);
    })
    .catch((error: unknown) => reportError(error, { source: "tasks.run" }));
}
