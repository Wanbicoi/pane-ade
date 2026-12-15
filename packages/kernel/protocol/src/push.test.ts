import { describe, expect, test } from "bun:test";
import {
  customCssChanged,
  kernelPushes,
  statePanes,
  stateSnapshot,
  stateSurface,
  stateSurfaceRemoved,
} from "./push.ts";

describe("kernel push catalog", () => {
  test("frozen topic list", () => {
    expect(Object.keys(kernelPushes)).toEqual([
      "state.snapshot",
      "state.config",
      "state.panes",
      "state.surface",
      "state.surfaceRemoved",
      "state.mobile",
      "state.view",
      "config.customCssChanged",
      "file.changed",
      "eval.run",
    ]);
  });

  test("excludes non-kernel and dead topics", () => {
    const names = Object.keys(kernelPushes);
    for (const topic of [
      "state.init",
      "state.layout",
      "state.dock",
      "ui.customCssChanged",
      "terminal.output",
      "explorer.changed",
    ]) {
      expect(names).not.toContain(topic);
    }
  });
});

describe("push payload schemas", () => {
  test("stateSnapshot accepts a full snapshot", () => {
    const snapshot = {
      rev: 1,
      workspaces: [],
      activeWorkspaceId: null,
      panes: [],
      surfaces: {},
    };
    expect(stateSnapshot.parse(snapshot)).toEqual(snapshot);
    expect(stateSnapshot.safeParse({ rev: 1 }).success).toBe(false);
  });

  test("statePanes requires panes", () => {
    expect(statePanes.safeParse({ rev: 1, surfaceId: "ws" }).success).toBe(false);
    expect(statePanes.safeParse({ rev: 1, surfaceId: "ws", panes: [] }).success).toBe(true);
  });

  test("customCssChanged requires present", () => {
    expect(customCssChanged.parse({ present: true })).toEqual({ present: true });
    expect(customCssChanged.safeParse({}).success).toBe(false);
  });
});

describe("surface payloads", () => {
  const dock = {
    id: "dock:top",
    kind: "dock",
    side: "top",
    order: 0,
    root: { type: "stack", tabs: [{ pane: "p1" }], active: "p1" },
  };
  const workspace = { id: "ws", kind: "workspace", root: null };

  test("stateSurface carries one surface and may carry its layout error", () => {
    expect(stateSurface.safeParse({ rev: 1, surface: dock }).success).toBe(true);
    expect(
      stateSurface.safeParse({
        rev: 1,
        surface: workspace,
        layoutError: { surfaceId: "ws", message: "unreadable" },
      }).success,
    ).toBe(true);
    expect(stateSurface.safeParse({ rev: 1 }).success).toBe(false);
  });

  test("stateSurfaceRemoved names the surface", () => {
    expect(stateSurfaceRemoved.safeParse({ rev: 1, id: "ws" }).success).toBe(true);
    expect(stateSurfaceRemoved.safeParse({ rev: 1 }).success).toBe(false);
  });

  test("a snapshot carries every surface by id, a workspace's and a dock side's", () => {
    const base = { rev: 1, workspaces: [], activeWorkspaceId: null, panes: [] };
    expect(
      stateSnapshot.safeParse({ ...base, surfaces: { ws: workspace, "dock:top": dock } }).success,
    ).toBe(true);
    expect(stateSnapshot.safeParse({ ...base, surfaces: { ws: { id: "ws" } } }).success).toBe(
      false,
    );
    expect(stateSnapshot.safeParse(base).success).toBe(false);
  });
});
