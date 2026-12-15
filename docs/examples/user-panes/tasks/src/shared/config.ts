import { z } from "zod";

const regexSource = z.string().min(1).max(512).refine(isRegex, { message: "not a valid regex" });

function isRegex(source: string): boolean {
  try {
    new RegExp(source);
    return true;
  } catch {
    return false;
  }
}

const relativePath = z
  .string()
  .min(1)
  .max(256)
  .refine((value) => !value.startsWith("/") && !value.split(/[\\/]/).includes(".."), {
    message: "must be relative to the workspace root and stay inside it",
  });

const taskSourceSchema = z.strictObject({
  name: z.string().min(1).max(64).meta({
    description: "Group label in the pane, and the key a run uses. Unique among the sources.",
  }),
  detect: relativePath.optional().meta({
    description:
      "A file or glob, relative to the workspace root. The source is skipped when nothing matches. Without it the source always applies.",
  }),
  list: z.string().min(1).max(2048).meta({
    description:
      "Shell command that prints the tasks, one per line. Text after a tab on a line is the task's description. Runs in the workspace root, or in `cwd`.",
  }),
  run: z.string().min(1).max(2048).includes("{task}").meta({
    description:
      "Shell command template that runs one task. `{task}` becomes the shell-quoted task name.",
  }),
  parse: regexSource.optional().meta({
    description:
      "For `list` output that is not one name per line: a regex run over each line, where group 1 is the task name and an optional group 2 its description.",
  }),
  cwd: relativePath.optional().meta({
    description: "Directory both commands run in, relative to the workspace root.",
  }),
  timeoutMs: z.number().int().min(100).max(60_000).default(5000).meta({
    description: "How long `list` may run, in milliseconds, before the source reports a failure.",
  }),
});

const DEFAULT_TASK_SOURCES: z.output<typeof taskSourceSchema>[] = [
  {
    name: "bun",
    detect: "package.json",
    list: `bun -e "for (const k of Object.keys(require('./package.json').scripts ?? {})) console.log(k)"`,
    run: "bun run {task}",
    timeoutMs: 5000,
  },
  {
    name: "make",
    detect: "Makefile",
    list: "grep -hE '^[A-Za-z0-9_-]+:([^=]|$)' Makefile | cut -d: -f1 | sort -u",
    run: "make {task}",
    timeoutMs: 5000,
  },
  {
    name: "cargo",
    detect: "Cargo.toml",
    list: "printf 'build\\ntest\\ncheck\\nclippy\\nrun\\n'",
    run: "cargo {task}",
    timeoutMs: 5000,
  },
];

// The pane's own config, read from its pane-ade.json. With no file, the defaults below apply.
export const tasksConfigSchema = z
  .strictObject({
    sources: z.array(taskSourceSchema).max(50).default(DEFAULT_TASK_SOURCES).meta({
      description:
        "Where tasks come from. pane-ade knows no tool: each source is a command that lists tasks and a template that runs one. Your list replaces the defaults (bun, make, cargo), so copy the ones you keep.",
    }),
    afterRun: z.enum(["preview", "list"]).default("preview").meta({
      description:
        "What a pick does once the run started: `preview` focuses the run's terminal, `list` leaves focus where it was.",
    }),
    placement: z.enum(["tab", "split"]).default("tab").meta({
      description:
        "Where a new run's terminal opens: a `tab` beside earlier runs, which keeps the layout from splitting, or a normal `split`.",
    }),
  })
  .refine(
    (config) => new Set(config.sources.map((source) => source.name)).size === config.sources.length,
    {
      message: "source names must be unique",
      path: ["sources"],
    },
  )
  .prefault({})
  .meta({ description: "The tasks pane: the scripts of a workspace, run in terminals." });

export type TasksConfig = z.infer<typeof tasksConfigSchema>;
export type TaskSource = TasksConfig["sources"][number];
export const TASKS_DEFAULT_CONFIG: TasksConfig = tasksConfigSchema.parse(undefined);
