import { join } from "node:path";
import { TERMINAL } from "@pane-ade/contracts/terminal";
import { defineServerPane, provideService } from "@pane-ade/sdk/server";
import { AGENTS } from "../shared/contract/index.ts";
import { AgentService } from "./service.ts";
import { openAgentStorage } from "./storage.ts";
import { followTerminalSignals } from "./terminal-signals.ts";

/** @public Loaded by path in a child process, never imported. */
// @unit agent.server Contribute the agents server surface
export default defineServerPane({
  services: async (ctx) => {
    // @call agent.open-storage Open the agents database
    const agents = new AgentService(
      await openAgentStorage(join(ctx.dataDir, "agents.db")),
      Date.now,
      (message, fields) => ctx.log("debug", message, fields),
    );
    // @call agent.init Load agent records
    await agents.init();
    // @call agent.follow-terminal-signals Turn terminal reports, prompts and exits into agent records
    followTerminalSignals(ctx.services.get(TERMINAL), agents, (message) =>
      ctx.log("warn", message),
    );
    // NOTE: A restarted terminal lost every PTY, so nothing it reported as running still is.
    ctx.onServiceResync((serviceId) => {
      // @call agent.drop-all-transient Forget running agents when the terminal process restarts
      if (serviceId === TERMINAL.id) void agents.dropAllTransient();
    });
    return [provideService(AGENTS, agents)];
  },
});
