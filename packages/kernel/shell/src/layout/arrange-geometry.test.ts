import { describe, expect, test } from "bun:test";
import { ghostBox, stripInsertAt } from "./arrange-geometry.ts";

const frame = { left: 100, top: 50, width: 400, height: 300 };
const body = { left: 110, top: 90, width: 380, height: 250 };
const zone = { left: 100, top: 100, width: 20, height: 200 };

describe("ghostBox", () => {
  test("a gutter takes the near half of the frame, side by side", () => {
    expect(ghostBox({ kind: "gutter", side: "left" }, { frame, body, zone })).toEqual({
      left: 100,
      top: 50,
      width: 200,
      height: 300,
    });
    expect(ghostBox({ kind: "gutter", side: "bottom" }, { frame, body, zone })).toEqual({
      left: 100,
      top: 200,
      width: 400,
      height: 150,
    });
  });

  test("a huge frame caps the ghost", () => {
    const wide = { left: 0, top: 0, width: 2000, height: 1000 };
    expect(ghostBox({ kind: "surface", side: "right" }, { frame: wide, body: null, zone })).toEqual(
      {
        left: 1740,
        top: 0,
        width: 260,
        height: 1000,
      },
    );
    expect(
      ghostBox({ kind: "surface", side: "top" }, { frame: wide, body: null, zone }).height,
    ).toBe(200);
  });

  test("the inner ring splits the body, the middle takes the body's middle", () => {
    expect(ghostBox({ kind: "inner", side: "right" }, { frame, body, zone })).toEqual({
      left: 300,
      top: 90,
      width: 190,
      height: 250,
    });
    expect(ghostBox({ kind: "center" }, { frame, body, zone })).toEqual({
      left: 205,
      top: 152.5,
      width: 190,
      height: 125,
    });
  });

  test("a slot opens around itself along the axis it divides", () => {
    expect(ghostBox({ kind: "slot", side: "right" }, { frame, body, zone })).toEqual({
      left: 50,
      top: 100,
      width: 120,
      height: 200,
    });
    expect(
      ghostBox(
        { kind: "slot", side: "bottom" },
        { frame: frame, body: body, zone: { ...zone, width: 200, height: 20 } },
      ),
    ).toEqual({
      left: 100,
      top: 50,
      width: 200,
      height: 120,
    });
  });
});

describe("stripInsertAt", () => {
  const tabs = [
    { start: 0, size: 100 },
    { start: 100, size: 100 },
  ];

  test("the near half of a tab drops before it, the far half after it", () => {
    expect(stripInsertAt(tabs, 20)).toEqual({ index: 0, zone: "tab-before" });
    expect(stripInsertAt(tabs, 80)).toEqual({ index: 0, zone: "tab-after" });
    expect(stripInsertAt(tabs, 120)).toEqual({ index: 1, zone: "tab-before" });
  });

  test("past the last tab drops after it, before the first drops before it", () => {
    expect(stripInsertAt(tabs, 500)).toEqual({ index: 1, zone: "tab-after" });
    expect(stripInsertAt(tabs, -20)).toEqual({ index: 0, zone: "tab-before" });
  });

  test("a strip with no tab takes no drop", () => {
    expect(stripInsertAt([], 10)).toBeNull();
  });
});
