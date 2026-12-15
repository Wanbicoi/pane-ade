import { CONTRACT_VERSION, emptyPaneDefinition, type PaneManifest } from "@pane-ade/sdk";
import { tasksConfigSchema } from "./config.ts";

export {
  TASKS_DEFAULT_CONFIG,
  type TaskSource,
  type TasksConfig,
  tasksConfigSchema,
} from "./config.ts";
export type {
  TaskCommand,
  TaskEntry,
  TaskMeta,
  TaskRun,
  TaskRunState,
  TaskSession,
  TaskSourceResult,
} from "./types.ts";
export { paneTask, TASK_META_KEY } from "./types.ts";

// The runs list and what can run. Its config (sources, afterRun, placement) is read from its own
// pane-ade.json; with no file, the defaults apply.
export const manifest = {
  id: "tasks",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: { tasks: emptyPaneDefinition("tasks", {}) },
  commands: [
    {
      id: "pane.newTasks",
      title: "New tasks pane",
      group: "pane",
      keywords: ["run", "scripts", "npm", "bun", "make", "cargo", "build"],
      bar: { side: "right", menu: "new-pane", order: 20, label: "tasks", icon: "list-checks" },
    },
    {
      id: "tasks.run",
      title: "Run a task",
      group: "tasks",
      keywords: ["run", "scripts", "npm", "bun", "make", "cargo", "build", "execute"],
    },
  ],
} as const satisfies PaneManifest;

/** The schema the loader checks the pane's pane-ade.json against, and the client reads. */
export const config = tasksConfigSchema;
