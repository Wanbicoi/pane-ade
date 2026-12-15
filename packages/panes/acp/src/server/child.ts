import { join } from "node:path";
import { AGENTS } from "@pane-ade/contracts/agents";
import { KERNEL } from "@pane-ade/sdk";
import { createPaneHosts, defineServerPane, provideService } from "@pane-ade/sdk/server";
import { ACP } from "../shared/contract/index.ts";
import { reportAgentState } from "./agent-report.ts";
import { spawnBackend } from "./backend.ts";
import { createAcpService } from "./service.ts";
import { createSessionStore } from "./store.ts";

/** @public Loaded by path in a child process, never imported. */
// @unit acp.server Contribute the ACP server surface
export default defineServerPane({
  services: (ctx) => {
    const hostFor = createPaneHosts(ctx.services.get(KERNEL));
    // @call acp.service Create the ACP service
    const acp = createAcpService({
      connect: spawnBackend,
      hostFor,
      // @call acp.session-store Keep each pane's session id
      store: createSessionStore(join(ctx.dataDir, "sessions.json"), ctx.log),
      log: ctx.log,
    });
    // @call acp.report-agent-state Show the session in the agents pane
    reportAgentState(
      acp,
      ctx.services.get(AGENTS),
      (message) => ctx.log("warn", message),
      (message, fields) => ctx.log("debug", message, fields),
    );
    return [provideService(ACP, acp)];
  },
});
