import { describe, expect, test } from "bun:test";
import { isImagePath, isVideoPath, mediaKindFor, mediaLimit, mediaMimeFor } from "./formats.ts";

const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
const MAX_VIDEO_BYTES = 4 * 1024 * 1024 * 1024;

describe("mediaKindFor", () => {
  test("recognizes image extensions case-insensitively", () => {
    for (const path of ["a.png", "b.JPG", "c.jpeg", "d.GIF", "e.webp", "f.avif", "g.svg"]) {
      expect(mediaKindFor(path)).toBe("image");
    }
  });

  test("recognizes only mp4 and webm as video", () => {
    expect(mediaKindFor("clip.mp4")).toBe("video");
    expect(mediaKindFor("clip.WEBM")).toBe("video");
    for (const path of ["clip.mov", "clip.m4v", "clip.ogv", "clip.mkv"]) {
      expect(mediaKindFor(path)).toBeNull();
    }
  });

  test("ignores unknown, dotless, and dotfiles", () => {
    expect(mediaKindFor("README")).toBeNull();
    expect(mediaKindFor("/a/b/.png")).toBeNull();
    expect(mediaKindFor("archive.zip")).toBeNull();
  });
});

describe("mediaMimeFor", () => {
  test("maps extensions to content types", () => {
    expect(mediaMimeFor("a.png")).toBe("image/png");
    expect(mediaMimeFor("a.svg")).toBe("image/svg+xml");
    expect(mediaMimeFor("a.mp4")).toBe("video/mp4");
    expect(mediaMimeFor("a.webm")).toBe("video/webm");
    expect(mediaMimeFor("a.html")).toBeNull();
  });
});

describe("path predicates", () => {
  test("splits image and video paths", () => {
    expect(isImagePath("a.png")).toBe(true);
    expect(isVideoPath("a.png")).toBe(false);
    expect(isVideoPath("a.webm")).toBe(true);
    expect(isImagePath("a.webm")).toBe(false);
  });
});

describe("mediaLimit", () => {
  test("uses the per-kind cap", () => {
    expect(mediaLimit("image")).toBe(MAX_IMAGE_BYTES);
    expect(mediaLimit("video")).toBe(MAX_VIDEO_BYTES);
    expect(MAX_VIDEO_BYTES).toBeGreaterThan(MAX_IMAGE_BYTES);
  });
});
