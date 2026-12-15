import type { PaneStatus } from "@pane-ade/sdk/client";
import type { Pane } from "./types.ts";
import { useClient } from "./use-client.ts";

// @unit ui.use-pane-status Read the status that panes report for one pane
// Calls every contributed status hook on each render and returns the
// first reported status. The hook list is fixed once the runtime exists, so
// the call order is stable and the rules of hooks hold. The pane header and
// any pane list read status through this, so neither names the pane that
// reports it.
export function usePaneStatus(pane: Pane): PaneStatus | undefined {
  const hooks = useClient().paneStatusHooks;
  let found: PaneStatus | undefined;
  for (const hook of hooks) {
    const status = hook(pane);
    if (found === undefined) found = status;
  }
  return found;
}
