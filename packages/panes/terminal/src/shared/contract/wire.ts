import { defineContract } from "@pane-ade/sdk";
import { z } from "zod";
import {
  terminalExitEventSchema,
  terminalOutputEventSchema,
  terminalPaneEventSchema,
  terminalReportEventSchema,
} from "./events.ts";
import { terminalReplaySchema, terminalSessionInfoSchema } from "./session.ts";

const terminalStartOptionsSchema = z.object({
  /** NOTE: The directory the process runs in. Required: there is no server-cwd fallback. */
  cwd: z.string(),
  argv: z.array(z.string()).optional(),
  cols: z.number().optional(),
  rows: z.number().optional(),
  env: z.record(z.string(), z.string()).optional(),
  /**
   * The host the process runs on. Omitted, or `local`, is this server's own user; any other
   * name is a configured host, and `cwd` is a path on it.
   */
  host: z.string().optional(),
});

export type TerminalStartOptions = z.infer<typeof terminalStartOptionsSchema>;

const pane = z.tuple([z.string()]);
const none = z.null();

/**
 * The terminal service as it crosses a process boundary. Events from one
 * provider arrive in emit order across all six streams. A session outlives its
 * process: after the exit it stays listed with `running: false`, its exit code
 * and its scrollback until `forget`. Bump `minor` for additions, `major` for breaks.
 */
export const TERMINAL_CONTRACT = defineContract({
  id: "terminal",
  version: { major: 4, minor: 0 },
  methods: {
    resolveShell: { params: z.tuple([]), result: z.string() },
    isRunning: { params: pane, result: z.boolean() },
    replay: { params: pane, result: terminalReplaySchema.nullable() },
    info: { params: pane, result: terminalSessionInfoSchema.nullable() },
    list: { params: z.tuple([]), result: z.array(terminalSessionInfoSchema), exposure: "both" },
    start: {
      params: z.tuple([z.string(), terminalStartOptionsSchema]),
      result: terminalSessionInfoSchema,
    },
    restart: {
      params: z.tuple([z.string(), terminalStartOptionsSchema]),
      result: terminalSessionInfoSchema,
    },
    write: { params: z.tuple([z.string(), z.string()]), result: none },
    resize: { params: z.tuple([z.string(), z.number(), z.number()]), result: none },
    kill: { params: pane, result: none },
    forget: { params: pane, result: none },
    closeAll: { params: z.tuple([]), result: none },
  },
  events: {
    started: { subscribe: "onStart", payload: terminalPaneEventSchema },
    output: { subscribe: "onOutput", payload: terminalOutputEventSchema },
    report: { subscribe: "onReport", payload: terminalReportEventSchema },
    prompt: { subscribe: "onPrompt", payload: terminalPaneEventSchema },
    reset: { subscribe: "onReset", payload: terminalPaneEventSchema },
    exit: { subscribe: "onExit", payload: terminalExitEventSchema },
  },
});
