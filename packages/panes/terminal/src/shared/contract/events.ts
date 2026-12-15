import { z } from "zod";
import { oscReportSchema } from "./report.ts";

/** A signal that names only the pane it belongs to: started, prompt and reset. */
export const terminalPaneEventSchema = z.object({ paneId: z.string() });

export const terminalOutputEventSchema = z.object({
  paneId: z.string(),
  data: z.string(),
  seq: z.number().int().nonnegative(),
});

export const terminalReportEventSchema = z.object({
  paneId: z.string(),
  report: oscReportSchema,
});

export const terminalExitEventSchema = z.object({
  paneId: z.string(),
  exitCode: z.number().int().nullable(),
});

/** Events a terminal emits. Per session they arrive in emit order. */
export interface TerminalEvents {
  /** A process was spawned for the pane, first start or restart; before any of its output. */
  started: z.infer<typeof terminalPaneEventSchema>;
  output: z.infer<typeof terminalOutputEventSchema>;
  report: z.infer<typeof terminalReportEventSchema>;
  prompt: z.infer<typeof terminalPaneEventSchema>;
  reset: z.infer<typeof terminalPaneEventSchema>;
  exit: z.infer<typeof terminalExitEventSchema>;
}
