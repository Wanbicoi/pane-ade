/** @public The terminal contract: the service key and the types it trades in. */
export {
  TERMINAL,
  type TerminalEvents,
  type TerminalReplay,
  type TerminalService,
  type TerminalSessionInfo,
  type TerminalStartOptions,
  terminalSessionInfoSchema,
} from "./contract/index.ts";
export { terminalManifest } from "./manifest.ts";
export { terminalPaneDefinition } from "./pane.ts";
