import { type TrpcQueries, trpcQuery } from "@pane-ade/ui";
import { type AgentRecordView, agentRecordSchema } from "../shared/index.ts";

/*
 * NOTE: Agents slice of the typed RPC map. Declared in the owning pane so the
 * kernel never names pane vocabulary; deleting the pane drops the slice.
 */
declare module "@pane-ade/ui" {
  interface TrpcQueries {
    "agents.list": { input: undefined; output: unknown };
  }
}

// @unit agent.list-client Fetch the agent list through RPC
export async function fetchAgents(): Promise<AgentRecordView[]> {
  // @call agent.list List agents
  const raw = await trpcQuery("agents.list" satisfies keyof TrpcQueries);
  return agentRecordSchema.array().parse(raw);
}
