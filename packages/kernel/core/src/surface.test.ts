import { describe, expect, test } from "bun:test";
import type { LayoutNode } from "./layout.ts";
import { surfaceSchema } from "./schema.ts";
import {
  clampFloatGeometry,
  type DockSurface,
  dockSurfaceId,
  dockSurfacesOf,
  emptyDockSurfaces,
  FLOAT_CASCADE_SLOTS,
  FLOAT_CASCADE_STEP,
  FLOAT_DEFAULT_SIZE,
  FLOAT_MAX_OFFSET,
  FLOAT_MAX_SIZE,
  FLOAT_MIN_HEIGHT,
  FLOAT_MIN_WIDTH,
  type FloatSurface,
  floatSurfacesOf,
  isFloatSurface,
  newFloatSurfaceId,
  nextFloatGeometry,
  nextFloatZ,
  paneSurfaceKind,
  type Surface,
  surfaceRoots,
} from "./surface.ts";

const stack = (...panes: string[]): LayoutNode => ({
  type: "stack",
  tabs: panes.map((pane) => ({ pane })),
  active: panes[0] ?? "",
});

describe("emptyDockSurfaces", () => {
  test("lists every side, configured sides first in their order, then the rest by default", () => {
    expect(emptyDockSurfaces(["left", "top"]).map((surface) => surface.side)).toEqual([
      "left",
      "top",
      "bottom",
      "right",
    ]);
    expect(emptyDockSurfaces([]).map((surface) => surface.side)).toEqual([
      "top",
      "bottom",
      "left",
      "right",
    ]);
  });

  test("ids name the side, order counts from zero, and no side has a stack", () => {
    const surfaces = emptyDockSurfaces(["right"]);
    expect(surfaces.map((surface) => surface.id)).toEqual([
      "dock:right",
      "dock:top",
      "dock:bottom",
      "dock:left",
    ]);
    expect(surfaces.map((surface) => surface.order)).toEqual([0, 1, 2, 3]);
    expect(surfaces.every((surface) => surface.root === null)).toBe(true);
  });
});

describe("dockSurfacesOf", () => {
  test("keeps only dock sides, sorted by order", () => {
    const [first, second] = emptyDockSurfaces(["left", "top"]);
    if (!first || !second) throw new Error("expected two sides");
    const workspace: Surface = { id: "w", kind: "workspace", root: null };
    expect(dockSurfacesOf([second, workspace, first]).map((surface) => surface.side)).toEqual([
      "left",
      "top",
    ]);
  });
});

describe("surfaceRoots", () => {
  test("lists each surface's tree in order, a missing tree as null", () => {
    const root = stack("w");
    const workspace: Surface = { id: "w", kind: "workspace", root };
    const [left] = emptyDockSurfaces(["left"]);
    if (!left) throw new Error("expected a side");
    const side: DockSurface = { ...left, root: stack("p") };
    expect(surfaceRoots([workspace, side, { ...left, id: "x", root: null }])).toEqual([
      root,
      side.root,
      null,
    ]);
    expect(surfaceRoots([])).toEqual([]);
  });
});

describe("paneSurfaceKind", () => {
  const surfaces: Record<string, Surface> = {
    w: { id: "w", kind: "workspace", root: null },
    [dockSurfaceId("left")]: { id: "dock:left", kind: "dock", side: "left", order: 0, root: null },
  };

  test("answers the kind of the pane's surface", () => {
    expect(paneSurfaceKind(surfaces, { surfaceId: "w" })).toBe("workspace");
    expect(paneSurfaceKind(surfaces, { surfaceId: "dock:left" })).toBe("dock");
  });

  test("answers undefined for a surface it does not hold", () => {
    expect(paneSurfaceKind(surfaces, { surfaceId: "gone" })).toBeUndefined();
  });
});

const float = (id: string, z: number, root: LayoutNode | null = null): FloatSurface => ({
  id,
  kind: "float",
  root,
  dx: 0,
  dy: 0,
  width: 560,
  height: 360,
  z,
});

describe("newFloatSurfaceId", () => {
  test("is f_<random> and differs per call", () => {
    const a = newFloatSurfaceId();
    expect(a).toMatch(/^f_[0-9a-f]{12}$/);
    expect(newFloatSurfaceId()).not.toBe(a);
  });
});

describe("floatSurfacesOf", () => {
  test("keeps only floats, lowest z first, equal z by id", () => {
    const workspace: Surface = { id: "w", kind: "workspace", root: null };
    const [side] = emptyDockSurfaces(["left"]);
    if (!side) throw new Error("expected a side");
    const listed = floatSurfacesOf([
      float("f_b", 2),
      workspace,
      float("f_c", 1),
      side,
      float("f_a", 2),
    ]);
    expect(listed.map((surface) => surface.id)).toEqual(["f_c", "f_a", "f_b"]);
    expect(isFloatSurface(workspace)).toBe(false);
  });
});

describe("paneSurfaceKind on a float", () => {
  test("answers float", () => {
    expect(paneSurfaceKind({ f_a: float("f_a", 1) }, { surfaceId: "f_a" })).toBe("float");
  });
});

describe("clampFloatGeometry", () => {
  test("rounds, and keeps size and offset within bounds", () => {
    expect(clampFloatGeometry({ dx: 10.4, dy: -3.6, width: 100, height: 99999 })).toEqual({
      dx: 10,
      dy: -4,
      width: FLOAT_MIN_WIDTH,
      height: FLOAT_MAX_SIZE,
    });
    expect(clampFloatGeometry({ dx: 1e9, dy: -1e9, width: 600, height: 400 })).toEqual({
      dx: FLOAT_MAX_OFFSET,
      dy: -FLOAT_MAX_OFFSET,
      width: 600,
      height: 400,
    });
    expect(clampFloatGeometry({ dx: 0, dy: 0, width: 240, height: 160 }).height).toBe(
      FLOAT_MIN_HEIGHT,
    );
  });

  test("a non-finite number falls back to a centered default", () => {
    expect(
      clampFloatGeometry({
        dx: Number.NaN,
        dy: Number.POSITIVE_INFINITY,
        width: Number.NaN,
        height: Number.NaN,
      }),
    ).toEqual({ dx: 0, dy: 0, ...FLOAT_DEFAULT_SIZE });
  });
});

describe("nextFloatGeometry", () => {
  test("the first float is centered at the default size", () => {
    expect(nextFloatGeometry([])).toEqual({ dx: 0, dy: 0, ...FLOAT_DEFAULT_SIZE });
  });

  test("each existing float moves the next by one cascade step, and the cascade wraps", () => {
    const floats = [float("f_a", 1), float("f_b", 2)];
    expect(nextFloatGeometry(floats, { w: 680, h: 440 })).toEqual({
      dx: 2 * FLOAT_CASCADE_STEP,
      dy: 2 * FLOAT_CASCADE_STEP,
      width: 680,
      height: 440,
    });
    const many = Array.from({ length: FLOAT_CASCADE_SLOTS }, (_, i) => float(`f_${i}`, i));
    expect(nextFloatGeometry(many).dx).toBe(0);
  });

  test("a declared size below the minimum is raised to it", () => {
    expect(nextFloatGeometry([], { w: 10, h: 10 })).toMatchObject({
      width: FLOAT_MIN_WIDTH,
      height: FLOAT_MIN_HEIGHT,
    });
  });
});

describe("nextFloatZ", () => {
  test("is one above the highest float, and 1 with none", () => {
    expect(nextFloatZ([])).toBe(1);
    expect(nextFloatZ([float("f_a", 3), float("f_b", 7)])).toBe(8);
  });
});

describe("float surfaceSchema", () => {
  const ok = float("f_a", 1, stack("a"));

  test("accepts a float with a tree or none", () => {
    expect(surfaceSchema.safeParse(ok).success).toBe(true);
    expect(surfaceSchema.safeParse({ ...ok, root: null }).success).toBe(true);
  });

  test("rejects an id that is not f_, missing or out-of-range geometry and a repeated tab key", () => {
    expect(surfaceSchema.safeParse({ ...ok, id: "w" }).success).toBe(false);
    expect(surfaceSchema.safeParse({ ...ok, width: undefined }).success).toBe(false);
    expect(surfaceSchema.safeParse({ ...ok, width: FLOAT_MIN_WIDTH - 1 }).success).toBe(false);
    expect(surfaceSchema.safeParse({ ...ok, height: FLOAT_MAX_SIZE + 1 }).success).toBe(false);
    expect(surfaceSchema.safeParse({ ...ok, dx: 1.5 }).success).toBe(false);
    expect(surfaceSchema.safeParse({ ...ok, z: -1 }).success).toBe(false);
    const twice: LayoutNode = {
      type: "split",
      dir: "vertical",
      children: [stack("a"), stack("a")],
    };
    expect(surfaceSchema.safeParse({ ...ok, root: twice }).success).toBe(false);
  });
});

describe("surfaceSchema", () => {
  test("accepts a workspace surface and a dock side with and without a stack", () => {
    expect(
      surfaceSchema.safeParse({ id: "w", kind: "workspace", root: stack("a", "b") }).success,
    ).toBe(true);
    expect(surfaceSchema.safeParse({ id: "w", kind: "workspace", root: null }).success).toBe(true);
    expect(
      surfaceSchema.safeParse({ id: "dock:top", kind: "dock", side: "top", order: 0, root: null })
        .success,
    ).toBe(true);
  });

  test("rejects an unknown kind or side, a stray active tab, and an id that is not the side's", () => {
    expect(surfaceSchema.safeParse({ id: "f", kind: "tile", root: null }).success).toBe(false);
    const dock = { id: "dock:top", kind: "dock", order: 0, root: null };
    expect(surfaceSchema.safeParse({ ...dock, side: "middle" }).success).toBe(false);
    expect(surfaceSchema.safeParse({ ...dock, side: "left" }).success).toBe(false);
    const stray = { type: "stack", tabs: [{ pane: "a" }], active: "z" };
    expect(surfaceSchema.safeParse({ id: "w", kind: "workspace", root: stray }).success).toBe(
      false,
    );
  });

  test("a dock side accepts a size, a collapsed flag and a split tree", () => {
    const root = {
      type: "split",
      dir: "vertical",
      children: [
        { type: "stack", tabs: [{ pane: "a" }], active: "a" },
        { type: "stack", tabs: [{ pane: "b" }], active: "b" },
      ],
    };
    const side = { id: "dock:left", kind: "dock", side: "left", order: 1, root };
    expect(surfaceSchema.safeParse({ ...side, size: 320, collapsed: true }).success).toBe(true);
    expect(surfaceSchema.safeParse({ ...side, size: 1.5 }).success).toBe(false);
    expect(surfaceSchema.safeParse({ ...side, collapsed: "yes" }).success).toBe(false);
  });

  test("a stored false collapse flag normalizes away", () => {
    const parsed = surfaceSchema.parse({
      id: "dock:left",
      kind: "dock",
      side: "left",
      order: 0,
      root: null,
      collapsed: false,
    });
    expect(JSON.parse(JSON.stringify(parsed))).toEqual({
      id: "dock:left",
      kind: "dock",
      side: "left",
      order: 0,
      root: null,
    });
  });

  test("a tree that holds a tab key twice is rejected", () => {
    const twice = {
      type: "split",
      dir: "vertical",
      children: [stack("a"), stack("a")],
    };
    expect(surfaceSchema.safeParse({ id: "w", kind: "workspace", root: twice }).success).toBe(
      false,
    );
  });
});
