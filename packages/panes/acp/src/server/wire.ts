import type { PanePublisher } from "@pane-ade/sdk/server";
import type { AcpService } from "../shared/contract/index.ts";

// @unit acp.wire-pushes Forward the session's entries and status to clients
// Entries upsert by id on the client; `entries` replaces the whole transcript (empty
// when the agent will replay one, whole once it has).
export function wireAcpMessages(acp: AcpService): PanePublisher {
  return {
    wire(emit) {
      const offEntry = acp.onEntry((event) => emit("acp.entry", event));
      const offStatus = acp.onStatus((event) => emit("acp.status", event));
      const offCommands = acp.onCommands((event) => emit("acp.commands", event));
      const offModes = acp.onModes((event) => emit("acp.modes", event));
      const offConfigOptions = acp.onConfigOptions((event) => emit("acp.configOptions", event));
      const offUsage = acp.onUsage((event) => emit("acp.usage", event));
      const offEntries = acp.onEntries((event) => emit("acp.entries", event));
      const offSubagents = acp.onSubagents((event) => emit("acp.subagents", event));
      const offSubagentEntry = acp.onSubagentEntry((event) => emit("acp.subagentEntry", event));
      return () => {
        offEntry();
        offStatus();
        offCommands();
        offModes();
        offConfigOptions();
        offUsage();
        offEntries();
        offSubagents();
        offSubagentEntry();
      };
    },
  };
}
