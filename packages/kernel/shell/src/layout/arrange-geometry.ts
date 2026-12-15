import type { Side, ZoneKind } from "./arrange-model.ts";

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const MAX_HALF_WIDTH = 260;
const MAX_HALF_HEIGHT = 200;
/** How far a slot's ghost reaches into the groups on both sides of it, in pixels. */
const SLOT_REACH = 50;

// The half of a box on one side, capped so a huge group does not paint a huge ghost
function half(box: Box, side: Side): Box {
  const width = Math.min(box.width / 2, MAX_HALF_WIDTH);
  const height = Math.min(box.height / 2, MAX_HALF_HEIGHT);
  if (side === "left") return { left: box.left, top: box.top, width, height: box.height };
  if (side === "right") {
    return { left: box.left + box.width - width, top: box.top, width, height: box.height };
  }
  if (side === "top") return { left: box.left, top: box.top, width: box.width, height };
  return { left: box.left, top: box.top + box.height - height, width: box.width, height };
}

/** The kind and side of the zone a ghost previews. */
interface GhostZone {
  kind: ZoneKind;
  side?: Side;
}

/** The boxes a ghost is worked out from: the frame, the group's body when there is one, and the zone itself. */
interface GhostBoxes {
  frame: Box;
  body: Box | null;
  zone: Box;
}

// @unit client.arrange-ghost Work out the box that previews what a drop on a zone makes
// Geometry only: a new group beside a frame takes the near half of the frame, a split inside a
// tab takes the near half of the group's body, a tab inside a tab the middle of the body, and a
// slot between two groups opens around itself.
export function ghostBox(zone: GhostZone, boxes: GhostBoxes): Box {
  const { kind, side } = zone;
  const { frame, body } = boxes;
  if (kind === "slot") {
    const along = side === "left" || side === "right";
    const at = boxes.zone;
    return along
      ? {
          left: at.left - SLOT_REACH,
          top: at.top,
          width: at.width + SLOT_REACH * 2,
          height: at.height,
        }
      : {
          left: at.left,
          top: at.top - SLOT_REACH,
          width: at.width,
          height: at.height + SLOT_REACH * 2,
        };
  }
  if (kind === "center") {
    const area = body ?? frame;
    return {
      left: area.left + area.width / 4,
      top: area.top + area.height / 4,
      width: area.width / 2,
      height: area.height / 2,
    };
  }
  if (kind === "inner") return half(body ?? frame, side ?? "left");
  return half(frame, side ?? "left");
}

/** A tab of a strip as the DOM lays it out: its start and size along the strip's axis. */
export interface StripTab {
  start: number;
  size: number;
}

// @unit client.arrange-strip-insert Find the tab a pointer over a strip drops beside, and whether before it or after
// The near half of a tab drops before it and the far half after it; a pointer past the last tab
// drops after it, and one before the first drops before it. Null for a strip with no tab.
export function stripInsertAt(
  tabs: readonly StripTab[],
  pointer: number,
): { index: number; zone: "tab-before" | "tab-after" } | null {
  const last = tabs.length - 1;
  if (last < 0) return null;
  for (const [index, tab] of tabs.entries()) {
    if (pointer < tab.start + tab.size / 2) return { index, zone: "tab-before" };
    if (pointer < tab.start + tab.size) return { index, zone: "tab-after" };
  }
  return { index: last, zone: "tab-after" };
}
