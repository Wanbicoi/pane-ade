import { clientState, reportError, shellWorkspaceId, trpcMutate } from "@pane-ade/ui";
import { setTermState } from "./state.ts";

// @unit terminal.restart-client Restart a terminal pane and recover from a failed request
// The optimistic "starting" state is reset when the server rejects,
// so the pane offers restart again instead of staying stuck.
export function restartTerminal(paneId: string): void {
  // @call terminal.set-state Show the pane as starting
  setTermState(paneId, "starting");
  // @call terminal.pane-runtime Restart the session through the pane runtime
  trpcMutate("terminal.restart", {
    paneId,
    workspaceId: shellWorkspaceId(clientState()) ?? undefined,
  }).catch((error: unknown) => {
    setTermState(paneId, "exited");
    reportError(error, { source: "terminal.restart" });
  });
}
