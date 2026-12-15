import { activeClient, clientState } from "./active.ts";
import { trpcSend } from "./trpc.ts";

// @unit ui.close-successor Ask the panes where focus goes when the focused pane closes
// Only a close of the focused pane moves focus, and a mobile view never does: its own
// history lands the phone. The first pane that names one wins; a name that is closing too
// is no answer.
function closeSuccessor(closing: readonly string[]): string | undefined {
  const state = clientState();
  if (state.shellMode === "mobile") return undefined;
  if (state.focusedPaneId === null || !closing.includes(state.focusedPaneId)) return undefined;
  for (const successor of activeClient().closeSuccessors) {
    const named = successor(closing);
    if (named !== undefined && !closing.includes(named)) return named;
  }
  return undefined;
}

// @unit ui.close-panes Close panes, naming the pane that takes their place
// The server shows that pane in the same change that removes the closed ones, so a stack
// never flashes its first tab on the way. Focus moves with it.
export function closePanes(paneIds: readonly string[]): void {
  // @call ui.close-successor Where focus goes
  const successor = closeSuccessor(paneIds);
  for (const paneId of paneIds) {
    // @call server.app-close-pane Close the pane
    trpcSend("pane.close", { paneId, activate: successor });
  }
  if (successor !== undefined) clientState().focus(successor);
}
