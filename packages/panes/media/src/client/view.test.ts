import { describe, expect, test } from "bun:test";
import {
  clampPan,
  clampScale,
  fitScale,
  formatBytes,
  formatDuration,
  formatMime,
  pinchGesture,
  pinchView,
  sourceName,
  zoomAtPoint,
} from "./view.ts";

describe("sourceName", () => {
  test("a file shows its last segment", () => {
    expect(sourceName({ kind: "file", path: "/a/b/c.png" })).toBe("c.png");
    expect(sourceName({ kind: "file", path: "C:\\a\\b.mp4" })).toBe("b.mp4");
  });

  test("a URL shows the name it was given", () => {
    expect(sourceName({ kind: "url", url: "/x/9", name: "screen.png" })).toBe("screen.png");
  });
});

describe("formatBytes", () => {
  test("formats each unit", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1023)).toBe("1023 B");
    expect(formatBytes(1536)).toBe("1.50 KB");
    expect(formatBytes(10 * 1024)).toBe("10.0 KB");
    expect(formatBytes(200 * 1024)).toBe("200 KB");
    expect(formatBytes(5 * 1024 ** 3)).toBe("5.00 GB");
  });
});

describe("formatDuration", () => {
  test("formats minutes and hours", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(42)).toBe("0:42");
    expect(formatDuration(3725)).toBe("1:02:05");
    expect(formatDuration(Number.NaN)).toBe("0:00");
  });
});

describe("formatMime", () => {
  test("shortens content types", () => {
    expect(formatMime("image/png")).toBe("png");
    expect(formatMime("image/svg+xml")).toBe("svg");
    expect(formatMime("video/mp4")).toBe("mp4");
    expect(formatMime("image/x-icon")).toBe("icon");
  });
});

describe("fitScale", () => {
  test("contains the image without upscaling", () => {
    expect(fitScale({ width: 800, height: 600 }, { width: 1600, height: 1200 })).toBe(0.5);
    expect(fitScale({ width: 800, height: 600 }, { width: 400, height: 300 })).toBe(1);
    expect(fitScale({ width: 0, height: 0 }, { width: 400, height: 300 })).toBe(1);
  });
});

describe("clampScale", () => {
  test("bounds zoom around the fit scale", () => {
    expect(clampScale(100, 0.5)).toBe(16);
    expect(clampScale(0.0001, 0.5)).toBe(0.05);
    expect(clampScale(1, 0.5)).toBe(1);
  });
});

describe("zoomAtPoint", () => {
  test("keeps the pointer anchored", () => {
    const next = zoomAtPoint({ scale: 1, x: 0, y: 0 }, { x: 100, y: 0 }, 2);
    expect(next.scale).toBe(2);
    expect(next.x).toBe(-100);
    expect(next.y).toBe(0);
  });

  test("keeps a center zoom centered", () => {
    expect(zoomAtPoint({ scale: 1, x: 0, y: 0 }, { x: 0, y: 0 }, 4)).toEqual({
      scale: 4,
      x: 0,
      y: 0,
    });
  });
});

describe("clampPan", () => {
  test("stops with a margin past the stage edges", () => {
    // The image's edge may come 24px inside the stage edge, so the edge shows.
    expect(
      clampPan({ x: 9999, y: 9999 }, { width: 2000, height: 1000 }, { width: 1000, height: 800 }),
    ).toEqual({ x: 524, y: 124 });
    expect(
      clampPan({ x: -9999, y: -9999 }, { width: 2000, height: 1000 }, { width: 1000, height: 800 }),
    ).toEqual({ x: -524, y: -124 });
  });

  test("keeps an image that fits the stage centred", () => {
    expect(
      clampPan({ x: 20, y: 20 }, { width: 400, height: 300 }, { width: 1000, height: 800 }),
    ).toEqual({ x: 0, y: 0 });
    expect(
      clampPan({ x: 20, y: 20 }, { width: 1000, height: 800 }, { width: 1000, height: 800 }),
    ).toEqual({ x: 0, y: 0 });
  });
});

describe("pinchGesture", () => {
  test("reads the distance and midpoint of two points", () => {
    expect(pinchGesture({ x: 0, y: 0 }, { x: 0, y: 40 })).toEqual({
      distance: 40,
      midpoint: { x: 0, y: 20 },
    });
  });
});

describe("pinchView", () => {
  test("spreading the fingers doubles the scale around their midpoint", () => {
    const from = pinchGesture({ x: -50, y: 0 }, { x: 50, y: 0 });
    const to = pinchGesture({ x: -100, y: 0 }, { x: 100, y: 0 });
    expect(pinchView({ scale: 1, x: 0, y: 0 }, from, to)).toEqual({ scale: 2, x: 0, y: 0 });
  });

  test("the point under the midpoint follows the fingers, and moving them pans", () => {
    const from = pinchGesture({ x: 0, y: 0 }, { x: 100, y: 0 });
    // The midpoint is at x = 50; the scale doubles and the fingers spread to 200 apart.
    const spread = pinchGesture({ x: 0, y: 0 }, { x: 200, y: 0 });
    expect(pinchView({ scale: 1, x: 0, y: 0 }, from, spread)).toEqual({ scale: 2, x: 0, y: 0 });

    // Same spacing as the start, with both fingers moved 10 right and 20 down: the image pans.
    const moved = pinchGesture({ x: 10, y: 20 }, { x: 110, y: 20 });
    expect(pinchView({ scale: 1, x: 0, y: 0 }, from, moved)).toEqual({ scale: 1, x: 10, y: 20 });
  });
});
