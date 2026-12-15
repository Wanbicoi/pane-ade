import type { ServerManifest } from "@pane-ade/sdk/server";
import { navigatorConfigSchema } from "../shared/config.ts";
import { navigatorManifest } from "../shared/manifest.ts";
import { createNavigatorRouter } from "./router.ts";
import { createNavigatorStore, type NavigatorStore } from "./store.ts";

// @unit navigator.server Contribute the navigator's storage and procedures
// The pane's storage reaches the manifest when the server activates it, before the
// router serves a call, so the router asks for the store when a call arrives.
function defineNavigatorServerManifest(): ServerManifest {
  let store: NavigatorStore | null = null;
  return {
    ...navigatorManifest,
    config: navigatorConfigSchema,
    activate(ctx) {
      store = createNavigatorStore(ctx.storage);
    },
    // @call navigator.trpc-router Serve the history over tRPC
    router: () =>
      createNavigatorRouter(() => {
        if (!store) throw new Error("the navigator has not started");
        return store;
      }),
  };
}

export const navigatorServerManifest = defineNavigatorServerManifest();
