import { describe, expect, test } from "bun:test";
import type { Pane } from "@pane-ade/ui";
import type { DockSide, DockSurface, LayoutNode } from "@pane-ade/ui/host";
import { hasVisibleBar } from "./fallback-bar.ts";

function pane(id: string, type: string): Pane {
  return {
    id,
    surfaceId: "dock:top",
    type,
    config: {},
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

const stack = (active: string, ...paneIds: string[]): LayoutNode => ({
  type: "stack" as const,
  tabs: paneIds.map((pane) => ({ pane })),
  active,
});

const side = (name: DockSide, root: LayoutNode | null, order = 0): DockSurface => ({
  id: `dock:${name}`,
  kind: "dock",
  side: name,
  order,
  root,
});

const empty = [side("top", null), side("left", null, 1)];

describe("hasVisibleBar", () => {
  test("an empty dock has no bar", () => {
    expect(hasVisibleBar(empty, [])).toBe(false);
  });

  test("a bar that is the active pane of a side is visible, on any side", () => {
    const panes = [pane("b1", "bar"), pane("t1", "terminal")];
    const top = [side("top", stack("b1", "b1"))];
    const bottom = [side("bottom", stack("b1", "b1", "t1"))];
    expect(hasVisibleBar(top, panes)).toBe(true);
    expect(hasVisibleBar(bottom, panes)).toBe(true);
  });

  test("a bar hidden behind another tab is not visible", () => {
    const panes = [pane("b1", "bar"), pane("t1", "terminal")];
    const dock = [side("top", stack("t1", "b1", "t1"))];
    expect(hasVisibleBar(dock, panes)).toBe(false);
  });

  test("a dock of other panes has no bar", () => {
    const dock = [side("left", stack("t1", "t1"))];
    expect(hasVisibleBar(dock, [pane("t1", "terminal")])).toBe(false);
  });

  test("a stack that names a pane the store does not know has no bar", () => {
    const dock = [side("top", stack("ghost", "ghost"))];
    expect(hasVisibleBar(dock, [])).toBe(false);
  });
});
