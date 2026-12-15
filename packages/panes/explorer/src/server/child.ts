import { KERNEL } from "@pane-ade/sdk";
import { createPaneHosts, defineServerPane, provideService } from "@pane-ade/sdk/server";
import { EXPLORER_WATCH } from "../shared/contract/index.ts";
import { ExplorerWatcher } from "./watcher.ts";

/** @public Loaded by path in a child process, never imported. */
export default defineServerPane({
  services: (ctx) => [
    provideService(EXPLORER_WATCH, new ExplorerWatcher(createPaneHosts(ctx.services.get(KERNEL)))),
  ],
});
