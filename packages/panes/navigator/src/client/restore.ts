import { clientState, setPaneView, trpcSend, workbench } from "@pane-ade/ui";
import type { Place } from "../shared/index.ts";
import { openPane } from "./open-pane.ts";

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// @unit navigator.restore-place Put the user back at a place
// A restore is a state write. The pane that still exists is pointed at its stored config and its
// stored view is written back with a restore stamp, which the pane answers by moving to it
// and marking it. A pane that is gone is opened again at the same config through the
// workbench. The answer is the place as it ended up (the pane may be a new one), or null
// when nothing could be shown.
export async function restorePlace(place: Place): Promise<Place | null> {
  const pane = openPane(clientState(), place.paneId);
  let paneId: string | null;
  if (pane && pane.type === place.paneType) {
    paneId = pane.id;
    if (!sameJson(pane.config, place.config)) {
      // @call server.app-update-pane Point the pane at what it showed
      trpcSend("pane.update", { paneId, config: place.config });
    }
    // @call ui.focus-pane Bring the pane forward, switching workspace if needed
    workbench.focusPane(paneId);
  } else {
    // @call ui.open Open the pane again at what it showed
    const opened = await workbench.open({
      target: { kind: "pane", type: place.paneType, config: objectOf(place.config) },
      inline: true,
    });
    paneId = opened.ok ? opened.paneId : null;
    if (paneId === null) return null;
  }
  // NOTE: A place with no view (a pane that reports none) still stamps the view the pane holds, so it
  // flashes like any other restore.
  const held = clientState().views[paneId]?.view ?? null;
  // @call ui.set-pane-view Write where it was looking, stamped as a restore
  setPaneView(paneId, place.view ?? held, { restoredAt: Date.now() });
  return { ...place, paneId };
}

function objectOf(config: unknown): Record<string, unknown> {
  return typeof config === "object" && config !== null && !Array.isArray(config)
    ? Object.fromEntries(Object.entries(config))
    : {};
}
