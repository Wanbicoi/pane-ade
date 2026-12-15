import { describe, expect, test } from "bun:test";
import {
  dockSides,
  floatPanes,
  floatSurfaces,
  maximizableRoots,
  shownRoots,
  workspaceRoot,
} from "./surfaces.ts";
import type { LayoutNode, Pane, Surface } from "./types.ts";

const stack = (pane: string): LayoutNode => ({ type: "stack", tabs: [{ pane }], active: pane });

const surfaces: Record<string, Surface> = {
  w1: { id: "w1", kind: "workspace", root: stack("a") },
  w2: { id: "w2", kind: "workspace", root: stack("b") },
  "dock:right": { id: "dock:right", kind: "dock", side: "right", order: 1, root: stack("r") },
  "dock:left": { id: "dock:left", kind: "dock", side: "left", order: 0, root: null },
};

describe("workspaceRoot", () => {
  test("is the tree of the workspace's surface", () => {
    expect(workspaceRoot({ surfaces }, "w2")).toEqual(stack("b"));
  });

  test("is null for no workspace, an unknown one, or a dock surface's id", () => {
    expect(workspaceRoot({ surfaces }, null)).toBeNull();
    expect(workspaceRoot({ surfaces }, "gone")).toBeNull();
    expect(workspaceRoot({ surfaces }, "dock:right")).toBeNull();
  });
});

describe("dockSides", () => {
  test("lists the dock surfaces by priority and leaves out workspace surfaces", () => {
    expect(dockSides({ surfaces }).map((side) => side.side)).toEqual(["left", "right"]);
  });
});

describe("shownRoots", () => {
  test("is the workspace's tree, then each dock side's in priority order", () => {
    expect(shownRoots({ surfaces }, "w1")).toEqual([stack("a"), null, stack("r")]);
  });

  test("holds a null for a workspace with no surface", () => {
    expect(shownRoots({ surfaces }, null)).toEqual([null, null, stack("r")]);
  });
});

describe("floats", () => {
  const withFloats: Record<string, Surface> = {
    ...surfaces,
    f_top: {
      id: "f_top",
      kind: "float",
      root: stack("t"),
      dx: 0,
      dy: 0,
      width: 400,
      height: 300,
      z: 5,
    },
    f_low: {
      id: "f_low",
      kind: "float",
      root: stack("l"),
      dx: 0,
      dy: 0,
      width: 400,
      height: 300,
      z: 2,
    },
  };
  const pane = (id: string, surfaceId: string): Pane => ({
    id,
    surfaceId,
    type: "demo",
    config: {},
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  });

  test("floatSurfaces lists the windows back to front", () => {
    expect(floatSurfaces({ surfaces: withFloats }).map((float) => float.id)).toEqual([
      "f_low",
      "f_top",
    ]);
  });

  test("shownRoots ends with the floats' trees; maximizableRoots has none of them", () => {
    expect(shownRoots({ surfaces: withFloats }, "w1")).toEqual([
      stack("a"),
      null,
      stack("r"),
      stack("l"),
      stack("t"),
    ]);
    expect(maximizableRoots({ surfaces: withFloats }, "w1")).toEqual([
      stack("a"),
      null,
      stack("r"),
    ]);
  });

  test("floatPanes keeps the panes that sit on a float surface", () => {
    const surfacePanes = [pane("d1", "dock:right"), pane("f1", "f_top"), pane("x", "gone")];
    expect(floatPanes({ surfaces: withFloats, surfacePanes }).map((entry) => entry.id)).toEqual([
      "f1",
    ]);
  });
});
