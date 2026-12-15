import { reportError, trpcSend, workbench } from "@pane-ade/ui";
import type { SiblingSlot, ZoneDrop } from "./arrange-model.ts";
import { zoneDropParams } from "./arrange-model.ts";
import { saveSiblingSizes } from "./arrange-sizes.ts";

// @unit client.arrange-pick-pane-type Ask which type of pane to open, or null when the user gave up
async function pickPaneType(): Promise<string | null> {
  // @call ui.pick Ask the user to choose a pane type
  const chosen = await workbench.pick({ kind: "pane-type" });
  return typeof chosen?.value === "string" ? chosen.value : null;
}

// @unit client.arrange-open-at-zone Open a pane the user picks at a zone of the guide, in one request
// `pane.create` takes the zone as a drop target, so the pane never shows on the way. A new group
// that joins a split takes half of its neighbour's share.
export function openPaneAtZone(drop: ZoneDrop, sibling?: SiblingSlot): void {
  const open = async (): Promise<void> => {
    const type = await pickPaneType();
    if (type === null) return;
    if (sibling) saveSiblingSizes(sibling);
    // @call server.app-create-pane-at Create the pane and drop it on the zone
    trpcSend("pane.create", { type, drop: zoneDropParams(drop) });
  };
  open().catch((error: unknown) => reportError(error, { source: "arrange.open" }));
}

// @unit client.arrange-open-on-surface Open a pane the user picks as the first group of an empty surface
export function openPaneOnSurface(surfaceId: string): void {
  const open = async (): Promise<void> => {
    const type = await pickPaneType();
    if (type === null) return;
    // @call server.app-create-pane Create the pane on the surface
    trpcSend("pane.create", { type, surfaceId });
  };
  open().catch((error: unknown) => reportError(error, { source: "arrange.open" }));
}
