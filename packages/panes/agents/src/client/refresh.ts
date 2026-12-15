import { errorMessage } from "@pane-ade/sdk";
import type { AgentRecordView } from "../shared/index.ts";
import { fetchAgents } from "./api.ts";
import { useAgents } from "./state.ts";

/*
 * NOTE: A fetch that started before a newer push must not overwrite it, and a push
 * that arrives after a failed fetch clears the error through `set`.
 */
let version = 0;

// @unit agent.refresh Fetch the agent list into the pane's client state
// Called on every (re)connect and from the pane's retry button, so a
// failed fetch is visible and recoverable instead of leaving an empty list.
export function refreshAgents(): void {
  const started = version;
  // @call agent.list-client Fetch the list
  fetchAgents().then(
    (agents) => {
      if (started === version) useAgents.getState().set(agents);
    },
    (error: unknown) => {
      if (started === version) useAgents.getState().setError(errorMessage(error));
    },
  );
}

// @unit agent.pushed Apply an `agents.changed` push
// Bumping the version drops any fetch that started before this push.
export function applyAgentsPush(agents: AgentRecordView[]): void {
  version += 1;
  useAgents.getState().set(agents);
}
