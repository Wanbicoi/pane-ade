import { describe, expect, test } from "bun:test";
import {
  FLOAT_MAX_OFFSET,
  FLOAT_MAX_SIZE,
  FLOAT_MIN_HEIGHT,
  FLOAT_MIN_WIDTH,
  type FloatSurface,
} from "@pane-ade/core";
import {
  dragFloatGeometry,
  floatKeyDelta,
  needsRaise,
  resizeFloatGeometry,
} from "./float-geometry.ts";

const start = { dx: 10, dy: -20, width: 560, height: 360 };

const float = (id: string, z: number): FloatSurface => ({
  id,
  kind: "float",
  root: null,
  dx: 0,
  dy: 0,
  width: 560,
  height: 360,
  z,
});

describe("dragFloatGeometry", () => {
  test("moves the center by the pointer distance and keeps the size", () => {
    expect(dragFloatGeometry(start, { x: 30, y: 15 })).toEqual({
      dx: 40,
      dy: -5,
      width: 560,
      height: 360,
    });
  });

  test("stops at the offset bound", () => {
    const moved = dragFloatGeometry(start, { x: 99_999, y: -99_999 });
    expect(moved.dx).toBe(FLOAT_MAX_OFFSET);
    expect(moved.dy).toBe(-FLOAT_MAX_OFFSET);
  });
});

describe("resizeFloatGeometry", () => {
  test("grows by the pointer distance and moves the center by half, so the top-left holds", () => {
    const grown = resizeFloatGeometry(start, { x: 100, y: 60 });
    expect(grown).toEqual({ dx: 60, dy: 10, width: 660, height: 420 });
    expect(start.dx - start.width / 2).toBe(grown.dx - grown.width / 2);
    expect(start.dy - start.height / 2).toBe(grown.dy - grown.height / 2);
  });

  test("shrinks down to the minimum size and no further, the corner holding at the bound", () => {
    const shrunk = resizeFloatGeometry(start, { x: -5000, y: -5000 });
    expect(shrunk.width).toBe(FLOAT_MIN_WIDTH);
    expect(shrunk.height).toBe(FLOAT_MIN_HEIGHT);
    expect(shrunk.dx - shrunk.width / 2).toBe(start.dx - start.width / 2);
    expect(shrunk.dy - shrunk.height / 2).toBe(start.dy - start.height / 2);
  });

  test("stops at the maximum size", () => {
    const grown = resizeFloatGeometry(start, { x: 99_999, y: 99_999 });
    expect(grown.width).toBe(FLOAT_MAX_SIZE);
    expect(grown.height).toBe(FLOAT_MAX_SIZE);
  });
});

describe("needsRaise", () => {
  const floats = [float("a", 1), float("b", 2)];

  test("a window below the top raises", () => {
    expect(needsRaise(floats, "a")).toBe(true);
  });

  test("the top window does not, nor does anything with no windows", () => {
    expect(needsRaise(floats, "b")).toBe(false);
    expect(needsRaise([], "a")).toBe(false);
  });
});

describe("floatKeyDelta", () => {
  test("an arrow is a step of 8 px, or 32 with Shift", () => {
    expect(floatKeyDelta("ArrowRight", { shift: false })).toEqual({ x: 8, y: 0 });
    expect(floatKeyDelta("ArrowLeft", { shift: false })).toEqual({ x: -8, y: 0 });
    expect(floatKeyDelta("ArrowDown", { shift: true })).toEqual({ x: 0, y: 32 });
    expect(floatKeyDelta("ArrowUp", { shift: true })).toEqual({ x: 0, y: -32 });
  });

  test("any other key is no step, whatever its name", () => {
    expect(floatKeyDelta("Enter", { shift: false })).toBeNull();
    expect(floatKeyDelta("constructor", { shift: false })).toBeNull();
  });
});
