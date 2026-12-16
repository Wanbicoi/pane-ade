import { t } from "@pane-ade/sdk/server";
import { z } from "zod";
import type { AgentsService } from "../shared/contract/index.ts";
import { agentRecordSchema } from "../shared/index.ts";

interface AgentsRouterDeps {
  agents: Pick<AgentsService, "list">;
}

// @unit agent.trpc-router tRPC fragment for the agents procedures
function buildAgentsRouter(deps: AgentsRouterDeps) {
  const { agents } = deps;
  return t.router({
    // @call agent.list List agents
    list: t.procedure
      .meta({
        description:
          "List the agents seen in open panes, each with its pane, title, last message, progress and state.",
      })
      .output(z.array(agentRecordSchema))
      .query(() => agents.list()),
  });
}

type AgentsRouter = ReturnType<typeof buildAgentsRouter>;

// @unit agent.create-router Create the agents tRPC router
export function createAgentsRouter(deps: AgentsRouterDeps): AgentsRouter {
  // @call agent.trpc-router Build the agents procedures
  return buildAgentsRouter(deps);
}
