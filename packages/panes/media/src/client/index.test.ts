/// <reference types="bun" />
import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { Pane } from "@pane-ade/sdk";
import type { Opener, ResolvedOpenTarget } from "@pane-ade/sdk/client";

const picks: { paneType: string; extensions?: readonly string[] }[] = [];
const opened: unknown[] = [];

const realUi = await import("@pane-ade/ui");
mock.module("@pane-ade/ui", () => ({
  ...realUi,
  trpcSend: () => {},
  clientState: () => ({ panes: [], focusedPaneId: null }),
  openPickedFile: (paneType: string, extensions?: readonly string[]) => {
    picks.push({ paneType, ...(extensions ? { extensions } : {}) });
    return Promise.resolve();
  },
  workbench: {
    focusPane: () => {},
    open: (request: unknown) => {
      opened.push(request);
      return Promise.resolve({ ok: true, paneId: null });
    },
  },
}));

const { mediaClientManifest } = await import("./index.tsx");

const openers: Opener[] = [];

mediaClientManifest.activate?.({
  registerOpener: (opener: Opener) => {
    openers.push(opener);
  },
} as never);

function file(path: string): ResolvedOpenTarget {
  return { kind: "file", path, workspaceId: "w1" };
}

function claimer(path: string): Opener | undefined {
  return openers.find((opener) => opener.match?.(file(path), { target: { kind: "file", path } }));
}

function pane(type: string, path: string): Pane {
  return {
    id: "p1",
    surfaceId: "w1",
    type,
    config: { path },
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

describe("media openers", () => {
  test("claim image and video paths by extension, and nothing else", () => {
    expect(claimer("/w/a.png")).toBeDefined();
    expect(claimer("/w/a.mp4")).toBeDefined();
    expect(claimer("/w/a.ts")).toBeUndefined();
    expect(claimer("/w/a.png")).not.toBe(claimer("/w/a.mp4"));
  });

  test("ask for the viewer of the path's kind", () => {
    const image = claimer("/w/a.png")?.open(file("/w/a.png"), {
      target: { kind: "file", path: "/w/a.png" },
    });
    const video = claimer("/w/a.mp4")?.open(file("/w/a.mp4"), {
      target: { kind: "file", path: "/w/a.mp4" },
    });
    expect(image).toMatchObject({ type: "image", config: { path: "/w/a.png" } });
    expect(video).toMatchObject({ type: "video", config: { path: "/w/a.mp4" } });
  });

  test("recognize a viewer that shows the same path, and no other", () => {
    const spec = claimer("/w/a.png")?.open(file("/w/a.png"), {
      target: { kind: "file", path: "/w/a.png" },
    });
    expect(spec?.isSame?.(pane("image", "/w/a.png"))).toBe(true);
    expect(spec?.isSame?.(pane("image", "/w/b.png"))).toBe(false);
  });
});

describe("media pane commands", () => {
  beforeEach(() => {
    picks.length = 0;
    opened.length = 0;
  });

  test("ask the shell for an image file to show in a new image pane", () => {
    mediaClientManifest.commandHandlers?.["pane.newImage"]?.();
    expect(picks).toEqual([
      {
        paneType: "image",
        extensions: [".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".svg"],
      },
    ]);
  });

  test("ask the shell for a video file to show in a new video pane", () => {
    mediaClientManifest.commandHandlers?.["pane.newVideo"]?.();
    expect(picks).toEqual([{ paneType: "video", extensions: [".mp4", ".webm"] }]);
  });
});
