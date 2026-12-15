/*
 * NOTE: The terminal contract: sessions and the signals they emit. Everything under
 * this folder imports only zod, `@pane-ade/sdk` and its own files, so the folder can
 * be copied verbatim for a pane that replaces or consumes the terminal.
 */
import { serviceKey } from "@pane-ade/sdk";
import type { TerminalService } from "./service.ts";
import { TERMINAL_CONTRACT } from "./wire.ts";

/** The pane type a terminal session runs in, for a pane that creates one. @public */
export const TERMINAL_PANE_TYPE = "terminal";

export const TERMINAL = serviceKey<TerminalService>("terminal", {
  contract: TERMINAL_CONTRACT,
});
export {
  type TerminalEvents,
  terminalExitEventSchema,
  terminalOutputEventSchema,
  terminalPaneEventSchema,
} from "./events.ts";
export {
  type AgentState,
  agentKindSchema,
  agentStateSchema,
  type OscReport,
  oscReportSchema,
} from "./report.ts";
export type { TerminalService } from "./service.ts";
export {
  type TerminalReplay,
  type TerminalSessionInfo,
  terminalSessionInfoSchema,
} from "./session.ts";
export { TERMINAL_CONTRACT, type TerminalStartOptions } from "./wire.ts";
