import { z } from "zod";
import {
  terminalExitEventSchema,
  terminalOutputEventSchema,
  terminalPaneEventSchema,
} from "./contract/index.ts";

const paneId = z.string();
const size = z.number().int().positive();

export const terminalInputParams = z.object({ paneId, data: z.string() });

export const terminalResizeParams = z.object({ paneId, cols: size, rows: size });

/** The workspace the caller works in: a terminal of the dock starts there, any other ignores it. */
const workspaceId = z.string().optional();

export const terminalStartParams = z.object({
  paneId,
  cols: size.optional(),
  rows: size.optional(),
  workspaceId,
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
