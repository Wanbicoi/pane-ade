import type { PanePublisher } from "@pane-ade/sdk/server";
import type { ExplorerWatchService } from "../shared/contract/index.ts";

// @unit explorer.wire-pushes Forward explorer changes to every client
export function wireExplorerMessages(
  watcher: Pick<ExplorerWatchService, "onChange">,
): PanePublisher {
  return {
    // @call explorer.on-change Subscribe to debounced changes
    wire: (emit) => watcher.onChange((event) => emit("explorer.changed", event)),
  };
}
