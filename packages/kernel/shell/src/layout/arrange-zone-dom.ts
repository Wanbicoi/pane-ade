import { PANE_DROP_ZONES } from "@pane-ade/core";
import {
  SIDES,
  type SiblingSlot,
  type Side,
  ZONE_KINDS,
  type Zone,
  type ZoneDrop,
  type ZoneKind,
} from "./arrange-model.ts";

/** What a zone element says about itself: the drop it stands for and how to preview it. */
interface ZoneReading {
  drop: ZoneDrop;
  kind: ZoneKind;
  side?: Side;
  sibling?: SiblingSlot;
}

// The attributes that carry a zone through the DOM, so a pointer over the guide reads the zone back
export function zoneAttributes(zone: Zone): Record<string, string | boolean | undefined> {
  const { drop, sibling } = zone;
  return {
    "data-arrange-zone": "",
    "data-kind": zone.kind,
    "data-side": zone.side,
    "data-disabled": zone.disabled || undefined,
    "data-target-pane": drop.paneId,
    "data-target-zone": drop.zone,
    "data-target-tab": drop.tabId,
    "data-surface-edge": drop.surfaceEdge || undefined,
    "data-sibling-path": sibling?.path,
    "data-sibling-index": sibling?.index.toString(),
    "data-sibling-neighbour": sibling?.neighbour.toString(),
  };
}

/** Read a zone element, or null for one that takes no drop (disabled, or naming no pane). */
export function readZone(element: HTMLElement): ZoneReading | null {
  const { dataset } = element;
  const zone = PANE_DROP_ZONES.find((candidate) => candidate === dataset.targetZone);
  const kind = ZONE_KINDS.find((candidate) => candidate === dataset.kind);
  const side = SIDES.find((candidate) => candidate === dataset.side);
  if (dataset.disabled !== undefined || !dataset.targetPane || !zone || !kind) return null;
  const sibling =
    dataset.siblingPath === undefined
      ? undefined
      : {
          path: dataset.siblingPath,
          index: Number(dataset.siblingIndex),
          neighbour: Number(dataset.siblingNeighbour),
        };
  return {
    drop: {
      paneId: dataset.targetPane,
      zone,
      ...(dataset.targetTab === undefined ? {} : { tabId: dataset.targetTab }),
      ...(dataset.surfaceEdge === undefined ? {} : { surfaceEdge: true }),
    },
    kind,
    ...(side === undefined ? {} : { side }),
    ...(sibling ? { sibling } : {}),
  };
}
