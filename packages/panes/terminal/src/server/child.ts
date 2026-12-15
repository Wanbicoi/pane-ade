import { join } from "node:path";
import { KERNEL } from "@pane-ade/sdk";
import { createPaneHosts, defineServerPane, provideService } from "@pane-ade/sdk/server";
import type { TerminalConfig } from "../shared/config.ts";
import { TERMINAL } from "../shared/contract/index.ts";
import { DEFAULT_COALESCE } from "./coalesce.ts";
import { TerminalManager } from "./manager.ts";
import { openTerminalStorage } from "./storage.ts";

let terminals: TerminalManager | null = null;

/** @public Loaded by path in a child process, never imported. */
export default defineServerPane({
  services: async (ctx) => {
    const hostFor = createPaneHosts(ctx.services.get(KERNEL));
    terminals = new TerminalManager(
      await openTerminalStorage(join(ctx.dataDir, "terminal.db")),
      {
        shell: () => ctx.config<TerminalConfig>()?.shell ?? null,
      },
      DEFAULT_COALESCE,
      { now: Date.now, hostFor },
    );
    return [provideService(TERMINAL, terminals)];
  },
  // NOTE: The PTYs are this process's children; end them with it.
  dispose: () => terminals?.closeAll(),
});
