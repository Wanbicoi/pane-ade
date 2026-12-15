import { KERNEL } from "@pane-ade/sdk";
import { createPaneHosts, defineServerPane, provideService } from "@pane-ade/sdk/server";
import { SEARCH } from "../shared/index.ts";
import { FileIndex } from "./file-index.ts";

/** @public Loaded by path in a child process, never imported. */
export default defineServerPane({
  services: (ctx) => [
    provideService(SEARCH, new FileIndex(createPaneHosts(ctx.services.get(KERNEL)))),
  ],
});
