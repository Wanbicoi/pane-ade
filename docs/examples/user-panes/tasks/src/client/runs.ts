import type { Pane } from "@pane-ade/ui";
import { paneTask, type TaskRun, type TaskSession } from "../shared/index.ts";

/**
 * The task panes joined with their terminal sessions, newest first. The pane is the record of a
 * run and its session the state, so the pane keeps nothing of its own. A pane without a session
 * is `idle`: the server restarted since the run, or the pane has not mounted yet.
 */
export function joinRuns(panes: readonly Pane[], sessions: readonly TaskSession[]): TaskRun[] {
  const bySession = new Map(sessions.map((session) => [session.paneId, session]));
  const runs: { run: TaskRun; sort: number }[] = [];
  for (const pane of panes) {
    const task = paneTask(pane);
    if (task === undefined) continue;
    const session = bySession.get(pane.id);
    runs.push({
      run: {
        paneId: pane.id,
        source: task.source,
        name: task.name,
        state: session === undefined ? "idle" : session.running ? "running" : "exited",
        exitCode: session?.exitCode ?? undefined,
        startedAt: session?.startedAt ?? undefined,
      },
      sort: pane.sort,
    });
  }
  return runs.sort((a, b) => b.sort - a.sort).map(({ run }) => run);
}

/** The task panes of a workspace, newest first: the ones a run may reuse or join as a tab. */
export function runPanesOf(panes: readonly Pane[]): Pane[] {
  return panes.filter((pane) => paneTask(pane) !== undefined).sort((a, b) => b.sort - a.sort);
}
