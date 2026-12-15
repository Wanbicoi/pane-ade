import type { PaneViewState } from "@pane-ade/protocol";
import { activeClient } from "./active.ts";
import type { UiClient } from "./client.ts";
import type { PaneViewValue } from "./store.ts";
import { trpcSend } from "./trpc.ts";
import { useClientState } from "./use-client.ts";

const SEND_DELAY_MS = 400;

type Timer = ReturnType<typeof setTimeout>;

const unsent = new WeakMap<UiClient, Map<string, Timer>>();

function unsentOf(client: UiClient): Map<string, Timer> {
  const known = unsent.get(client);
  if (known) return known;
  const created = new Map<string, Timer>();
  unsent.set(client, created);
  return created;
}

// @unit ui.use-pane-view Read where a pane is looking
// The view state is live, not intent: it is the pane's cursor, scroll anchor or
// focused row, kept in the client store and synced through its own push. A
// pane renders from it and the pane that wrote it defines its shape.
export function usePaneView(paneId: string): PaneViewValue | undefined {
  return useClientState((state) => state.views[paneId]);
}

// @unit ui.set-pane-view Record where a pane is looking and sync it
// The store takes the value at once, so a reader sees it with no wait. The
// send rests for a moment and coalesces, so a sweep of the cursor sends its last
// stop. A write that carries `restoredAt` (a restore, which other clients and
// the pane's flash depend on) is sent at once. A write of the position already
// held does nothing.
export function setPaneView(
  paneId: string,
  view: PaneViewValue["view"],
  options: { restoredAt?: number } = {},
): void {
  const client = activeClient();
  const held = client.store.getState().views[paneId];
  // NOTE: A pane that reports the position it already holds changes nothing, so a restore's
  // stamp survives the pane settling onto the place it was restored to.
  if (
    options.restoredAt === undefined &&
    held !== undefined &&
    JSON.stringify(held.view) === JSON.stringify(view)
  ) {
    return;
  }
  const value: PaneViewValue =
    options.restoredAt === undefined ? { view } : { view, restoredAt: options.restoredAt };
  client.store.getState().setView(paneId, value);

  const timers = unsentOf(client);
  const waiting = timers.get(paneId);
  if (waiting !== undefined) clearTimeout(waiting);
  const send = (): void => {
    timers.delete(paneId);
    trpcSend("pane.setView", { paneId, ...value }, { severity: "warning", key: "pane.setView" });
  };
  if (options.restoredAt !== undefined) {
    timers.delete(paneId);
    send();
    return;
  }
  timers.set(paneId, setTimeout(send, SEND_DELAY_MS));
}

// @unit ui.receive-pane-view Take a pane's view state the server pushed
// A pane with a local write still waiting to be sent keeps it: the push is
// older, and taking it would move the cursor back. Everything else is taken, so
// another client's position and a restore reach this one.
export function receivePaneView(client: UiClient, entry: PaneViewState): void {
  if (unsentOf(client).has(entry.paneId)) return;
  const value: PaneViewValue =
    entry.restoredAt === undefined
      ? { view: entry.view }
      : { view: entry.view, restoredAt: entry.restoredAt };
  client.store.getState().setView(entry.paneId, value);
}
