import { z } from "zod";

export const terminalReplaySchema = z.object({ data: z.string(), seq: z.number() });

export type TerminalReplay = z.infer<typeof terminalReplaySchema>;

export const terminalSessionInfoSchema = z.object({
  paneId: z.string(),
  running: z.boolean(),
  pid: z.number().int().nullable(),
  cwd: z.string(),
  argv: z.array(z.string()),
  cols: z.number().int().positive(),
  rows: z.number().int().positive(),
  /** Epoch milliseconds the process started. */
  startedAt: z.number().int(),
  /** The exit code once `running` is false; null while it runs or when the process died without one. */
  exitCode: z.number().int().nullable(),
});

export type TerminalSessionInfo = z.infer<typeof terminalSessionInfoSchema>;
