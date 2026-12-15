import { TERMINAL } from "@pane-ade/contracts/terminal";
import type { ServerManifest } from "@pane-ade/sdk/server";
import { AGENTS } from "../shared/contract/index.ts";
import { agentsManifest } from "../shared/manifest.ts";
import { agentMigrations } from "./migrations/index.ts";
import { createAgentsRouter } from "./router.ts";

export const agentsServerManifest: ServerManifest = {
  ...agentsManifest,
  provides: [AGENTS],
  requires: [TERMINAL],
  process: { child: "agents" },
  migrations: agentMigrations,
  router: (_deps, services) => createAgentsRouter({ agents: services.require(AGENTS) }),
  // @unit agent.publish-changes Push the full agent list to clients whenever it changes
  publishers: (_deps, services) => [
    {
      // @call agent.on-change Subscribe to agent changes
      wire: (emit) =>
        services.require(AGENTS).onChange((agents) => emit("agents.changed", { agents })),
    },
  ],
  // @unit agent.forget-pane-agents Drop a closed pane's agents
  onPaneClose: (_deps, services) => [
    // @call agent.handle-reset Forget the pane's agents
    (paneId) => services.require(AGENTS).handleReset(paneId),
  ],
};
