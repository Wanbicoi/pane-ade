import { type TrpcMutations, trpcQuery, trpcSend } from "@pane-ade/ui";
import {
  type NavigatorLoad,
  type NavigatorSaveParams,
  navigatorLoadSchema,
} from "../shared/index.ts";

/*
 * NOTE: Navigator slice of the typed RPC map, declared in the owning pane so the kernel
 * never names pane vocabulary.
 */
declare module "@pane-ade/ui" {
  interface TrpcQueries {
    "navigator.load": { input: undefined; output: unknown };
  }
  interface TrpcMutations {
    "navigator.save": { input: NavigatorSaveParams; output: unknown };
  }
}

// @unit navigator.load-history Read the stored history through RPC
export async function loadHistory(): Promise<NavigatorLoad> {
  // @call navigator.store-load Read the stored history
  // @call ui.trpc-query Read the stored history
  const raw = await trpcQuery("navigator.load");
  return navigatorLoadSchema.parse(raw);
}

// @unit navigator.save-history Store the stops that changed through RPC
export function saveHistory(change: TrpcMutations["navigator.save"]["input"]): void {
  // @call navigator.store-save Store the stops that changed
  trpcSend("navigator.save", change, { severity: "warning", key: "navigator.save" });
}
