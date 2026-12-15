/*
 * NOTE: The explorer contract: watching the directories tree panes have expanded.
 * Everything under this folder imports only zod, `@pane-ade/sdk` and its own files,
 * so the folder can be copied verbatim for a pane that replaces or consumes
 * the explorer's watcher.
 */
import { serviceKey } from "@pane-ade/sdk";
import type { ExplorerWatchService } from "./service.ts";
import { EXPLORER_CONTRACT } from "./wire.ts";

export const EXPLORER_WATCH = serviceKey<ExplorerWatchService>("explorer.watch", {
  contract: EXPLORER_CONTRACT,
});
export type { ExplorerWatchService } from "./service.ts";
export { EXPLORER_CONTRACT, type ExplorerChangedEvent } from "./wire.ts";
