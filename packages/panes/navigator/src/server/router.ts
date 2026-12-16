import { t } from "@pane-ade/sdk/server";
import { z } from "zod";
import { navigatorLoadSchema, navigatorSaveParams } from "../shared/index.ts";
import type { NavigatorStore } from "./store.ts";

// @unit navigator.trpc-router tRPC fragment for the navigator procedures
// The tree is read once when the client starts and written as small changes after that.
function buildNavigatorRouter(store: () => NavigatorStore) {
  return t.router({
    // @call navigator.store-load Read the stored history
    load: t.procedure
      .meta({
        description:
          "Read the stored navigation history: every stop (pane, config, view, parent) and the current stop.",
      })
      .output(navigatorLoadSchema)
      .query(() => store().load()),
    // @call navigator.store-save Store the stops that changed
    save: t.procedure
      .meta({
        description:
          "Write the stops that changed and the current stop to the database. The browser's navigator owns this history; a caller's write can be overwritten by it.",
      })
      .input(navigatorSaveParams)
      .output(z.void())
      .mutation(({ input }) => store().save(input)),
  });
}

type NavigatorRouter = ReturnType<typeof buildNavigatorRouter>;

// @unit navigator.create-router Create the navigator tRPC router
export function createNavigatorRouter(store: () => NavigatorStore): NavigatorRouter {
  // @call navigator.trpc-router Build the navigator procedures
  return buildNavigatorRouter(store);
}
