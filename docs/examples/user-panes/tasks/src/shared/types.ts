import type { Pane } from "@pane-ade/sdk";
import { z } from "zod";

/** One runnable task: its name and, when the source gives one, a description. */
export interface TaskEntry {
  readonly name: string;
  readonly detail?: string;
}

/** What one source can run in a workspace; `error` says why a source lists nothing. */
export interface TaskSourceResult {
  readonly source: string;
  readonly tasks: readonly TaskEntry[];
  readonly error?: string;
}

/** `idle`: the pane exists but has no session (the server restarted since the run). */
export type TaskRunState = "running" | "exited" | "idle";

/** One task run: the terminal pane that shows it and what the terminal session says. */
export interface TaskRun {
  readonly paneId: string;
  readonly source: string;
  readonly name: string;
  readonly state: TaskRunState;
  /** The exit code of a finished run; undefined while it runs or when it died without one. */
  readonly exitCode: number | undefined;
  readonly startedAt: number | undefined;
}

/** The terminal session of a pane, as the server sends it: JSON has no undefined, so absence is null. */
export interface TaskSession {
  readonly paneId: string;
  readonly running: boolean;
  readonly exitCode: number | null;
  readonly startedAt: number | null;
}

/** The command that runs a task: argv for the terminal pane, its cwd, and where it opens. */
export interface TaskCommand {
  readonly argv: readonly string[];
  readonly cwd: string;
  readonly placement: "tab" | "split";
}

/** The `meta` key a run's terminal pane carries, so the pane can be found as a run again. */
export const TASK_META_KEY = "task";

const taskMeta = z.object({ source: z.string(), name: z.string() });

/** What a run's terminal config looks like when it was made by this pane. */
const runConfig = z.object({ meta: z.object({ [TASK_META_KEY]: taskMeta }) });

export type TaskMeta = z.infer<typeof taskMeta>;

/** The task a terminal pane was created for, or undefined for any other pane. */
export function paneTask(pane: Pick<Pane, "type" | "config">): TaskMeta | undefined {
  if (pane.type !== "terminal") return undefined;
  const parsed = runConfig.safeParse(pane.config);
  return parsed.success ? parsed.data.meta[TASK_META_KEY] : undefined;
}
