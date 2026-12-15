import { describe, expect, test } from "bun:test";
import type { Zone } from "./arrange-model.ts";
import { readZone, zoneAttributes } from "./arrange-zone-dom.ts";

// Build the element a zone view renders, from the attributes alone
function elementOf(zone: Zone): HTMLElement {
  const element = document.createElement("div");
  for (const [name, value] of Object.entries(zoneAttributes(zone))) {
    if (value === undefined || value === false) continue;
    element.setAttribute(name, value === true ? "" : value);
  }
  return element;
}

describe("zone attributes", () => {
  test("a zone read back from its element is the zone it was written from", () => {
    const zone: Zone = {
      kind: "slot",
      side: "right",
      disabled: false,
      drop: { paneId: "a", zone: "right", tabId: "tabs_g" },
      sibling: { path: "root-1", index: 2, neighbour: 1 },
    };
    expect(readZone(elementOf(zone))).toEqual({
      kind: "slot",
      side: "right",
      drop: { paneId: "a", zone: "right", tabId: "tabs_g" },
      sibling: { path: "root-1", index: 2, neighbour: 1 },
    });
  });

  test("a surface ring keeps its edge flag", () => {
    const zone: Zone = {
      kind: "surface",
      side: "top",
      disabled: false,
      drop: { paneId: "a", zone: "top", surfaceEdge: true },
    };
    expect(readZone(elementOf(zone))?.drop).toEqual({
      paneId: "a",
      zone: "top",
      surfaceEdge: true,
    });
  });

  test("a disabled zone, or one with no pane, takes no drop", () => {
    const base: Zone = {
      kind: "gutter",
      side: "left",
      disabled: true,
      drop: { paneId: "a", zone: "left" },
    };
    expect(readZone(elementOf(base))).toBeNull();
    expect(
      readZone(elementOf({ ...base, disabled: false, drop: { paneId: "", zone: "left" } })),
    ).toBeNull();
  });
});
