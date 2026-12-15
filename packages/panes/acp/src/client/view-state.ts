import type {
  AcpCommand,
  AcpConfigOption,
  AcpEntry,
  AcpModes,
  AcpStatus,
  AcpUsage,
} from "../shared/index.ts";
import type { AcpPaneState } from "./state.ts";

export type AcpViewState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | {
      kind: "ready";
      status: AcpStatus;
      entries: readonly AcpEntry[];
      commands: readonly AcpCommand[];
      modes: AcpModes | null;
      configOptions: readonly AcpConfigOption[];
      usage: AcpUsage | null;
    };

// @unit acp.view-state Pick loading, error or the conversation
// A failed start has no status to show, so the message stands alone. A session
// the agent ended is still `ready` here: its transcript stays readable and the
// status line carries the reason and the restart button. While the agent
// replays a stored conversation the pane already shows what has arrived.
export function acpViewState(pane: AcpPaneState | undefined): AcpViewState {
  if (pane?.error != null) return { kind: "error", message: pane.error };
  const status = pane?.status;
  if (!pane || !status) return { kind: "loading" };
  if (status.state === "starting" && pane.entries.length === 0) return { kind: "loading" };
  return {
    kind: "ready",
    status,
    entries: pane.entries,
    commands: pane.commands,
    modes: pane.modes,
    configOptions: pane.configOptions,
    usage: pane.usage,
  };
}
