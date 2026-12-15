import { describe, expect, test } from "bun:test";
import { DOCK_MAX_SIZE, DOCK_MIN_SIZE } from "@pane-ade/ui/host";
import { dockSizeForKey } from "./dock-resize.ts";

const STEP = 16;

describe("dockSizeForKey", () => {
  test("an arrow toward the edge grows the side and the opposite arrow shrinks it", () => {
    expect(dockSizeForKey("ArrowRight", "left", 260)).toBe(260 + STEP);
    expect(dockSizeForKey("ArrowLeft", "left", 260)).toBe(260 - STEP);
    expect(dockSizeForKey("ArrowLeft", "right", 260)).toBe(260 + STEP);
    expect(dockSizeForKey("ArrowRight", "right", 260)).toBe(260 - STEP);
    expect(dockSizeForKey("ArrowDown", "top", 260)).toBe(260 + STEP);
    expect(dockSizeForKey("ArrowUp", "top", 260)).toBe(260 - STEP);
    expect(dockSizeForKey("ArrowUp", "bottom", 260)).toBe(260 + STEP);
    expect(dockSizeForKey("ArrowDown", "bottom", 260)).toBe(260 - STEP);
  });

  test("the wrong axis and unrelated keys do nothing", () => {
    expect(dockSizeForKey("ArrowUp", "left", 260)).toBeNull();
    expect(dockSizeForKey("ArrowLeft", "top", 260)).toBeNull();
    expect(dockSizeForKey("PageDown", "left", 260)).toBeNull();
  });

  test("Home and End jump to the bounds", () => {
    expect(dockSizeForKey("Home", "left", 260)).toBe(DOCK_MIN_SIZE);
    expect(dockSizeForKey("End", "left", 260)).toBe(DOCK_MAX_SIZE);
  });

  test("a step past a bound clamps to it", () => {
    expect(dockSizeForKey("ArrowLeft", "left", DOCK_MIN_SIZE)).toBe(DOCK_MIN_SIZE);
    expect(dockSizeForKey("ArrowRight", "left", DOCK_MAX_SIZE)).toBe(DOCK_MAX_SIZE);
  });
});
