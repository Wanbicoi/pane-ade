import { z } from "zod";
import {
  terminalExitEventSchema,
  terminalOutputEventSchema,
  terminalPaneEventSchema,
} from "./contract/index.ts";

const paneId = z.string();
const size = z.number().int().positive();

export const terminalInputParams = z.object({
  paneId,
  data: z.string().meta({
    description:
      'Keys as a keyboard sends them. Enter is "\\r", not "\\n"; JSON turns it into the key.',
  }),
});

export const terminalResizeParams = z.object({ paneId, cols: size, rows: size });

/** The workspace the caller works in: a terminal of the dock starts there, any other ignores it. */
const workspaceId = z.string().optional();

export const terminalStartParams = z.object({
  paneId,
  cols: size.optional().meta({
    description: "Columns of the new shell; the browser sends its own when it shows the pane.",
  }),
  rows: size.optional().meta({ description: "Rows of the new shell." }),
  workspaceId,
});

export const terminalReadParams = z.object({
  paneId,
  lines: z.number().int().positive().optional().meta({
    description: "Return only the last this many lines. Without it, the whole scrollback.",
  }),
});

export const terminalReadResult = z.object({
  running: z.boolean().meta({ description: "Whether the shell process still runs." }),
  text: z.string().meta({ description: "The output as plain text, escape codes removed." }),
});

export const terminalKillParams = z.object({ paneId });

export const terminalRestartParams = z.object({ paneId, workspaceId });

export const terminalOutputPush = terminalOutputEventSchema;

export const terminalExitPush = terminalExitEventSchema;

export const terminalStartedPush = terminalPaneEventSchema;

export type TerminalInputParams = z.infer<typeof terminalInputParams>;
export type TerminalResizeParams = z.infer<typeof terminalResizeParams>;
export type TerminalStartParams = z.infer<typeof terminalStartParams>;
export type TerminalKillParams = z.infer<typeof terminalKillParams>;
export type TerminalRestartParams = z.infer<typeof terminalRestartParams>;
