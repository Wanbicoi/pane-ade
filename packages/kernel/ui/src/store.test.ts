import { beforeEach, describe, expect, test } from "bun:test";
import { fileWorkspaceId } from "./file-workspace.ts";
import { createUiStore } from "./store.ts";
import { floatSurfaces } from "./surfaces.ts";

const useStore = createUiStore();

import type { DockSurface, FloatSurface, LayoutNode, Pane, Surface } from "./types.ts";

function pane(id: string, surfaceId = "w1"): Pane {
  return {
    id,
    surfaceId,
    type: "demo",
    config: {},
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

function searchPane(id: string, surfaceId: string): Pane {
  return { ...pane(id, surfaceId), type: "search" };
}

function workspaceSurface(root: LayoutNode | null, id = "w1"): Surface {
  return { id, kind: "workspace", root };
}

function floatSurface(id: string, z: number, root: LayoutNode | null = null): FloatSurface {
  return { id, kind: "float", root, dx: 0, dy: 0, width: 560, height: 360, z };
}

function dockSurface(side: "left" | "top", order: number, root: LayoutNode | null): DockSurface {
  return { id: `dock:${side}`, kind: "dock", side, order, root };
}

beforeEach(() => {
  useStore.setState({
    rev: 0,
    activeWorkspaceId: "w1",
    panes: [pane("p1"), pane("p2")],
    surfacePanes: [],
    surfaces: {},
    layoutError: null,
    focusedPaneId: null,
    maximizedId: null,
  });
});

describe("maximize", () => {
  test("toggles the focused pane and focuses it", () => {
    useStore.getState().toggleMax("p1");
    expect(useStore.getState().maximizedId).toBe("p1");
    expect(useStore.getState().focusedPaneId).toBe("p1");

    useStore.getState().toggleMax("p1");
    expect(useStore.getState().maximizedId).toBeNull();
  });

  test("ignores a pane of a float", () => {
    useStore.setState({
      surfacePanes: [pane("pf", "f_1")],
      surfaces: { f_1: floatSurface("f_1", 1) },
    });
    useStore.getState().toggleMax("pf");
    expect(useStore.getState().maximizedId).toBeNull();
  });

  test("ignores a layout tab that sits in a float", () => {
    const tab: LayoutNode = {
      type: "stack",
      tabs: [{ id: "lt", layout: { type: "stack", tabs: [{ pane: "pf" }], active: "pf" } }],
      active: "lt",
    };
    useStore.setState({ surfaces: { f_1: floatSurface("f_1", 1, tab) } });
    useStore.getState().toggleMax("lt");
    expect(useStore.getState().maximizedId).toBeNull();
  });

  test("focusing another pane restores the layout", () => {
    useStore.getState().toggleMax("p1");
    useStore.getState().focus("p2");
    expect(useStore.getState().maximizedId).toBeNull();
  });

  test("a newly created pane restores the layout", () => {
    useStore.getState().toggleMax("p1");
    useStore.getState().applyPanes("w1", [pane("p1"), pane("p2"), pane("p3")], 1);
    expect(useStore.getState().maximizedId).toBeNull();
  });

  test("removing the maximized pane restores the layout", () => {
    useStore.getState().toggleMax("p1");
    useStore.getState().applyPanes("w1", [pane("p2")], 1);
    expect(useStore.getState().maximizedId).toBeNull();
  });

  test("an unrelated pane update keeps the maximize state", () => {
    useStore.getState().toggleMax("p1");
    useStore.getState().applyPanes("w1", [pane("p1"), pane("p2")], 1);
    expect(useStore.getState().maximizedId).toBe("p1");
  });

  const tabbed = {
    type: "stack" as const,
    tabs: [
      { pane: "p1" },
      { id: "t1", layout: { type: "stack" as const, tabs: [{ pane: "p2" }], active: "p2" } },
    ],
    active: "t1",
  };

  test("a layout tab maximizes as a whole and keeps focus inside it", () => {
    useStore.setState({ surfaces: { w1: workspaceSurface(tabbed) } });
    useStore.getState().toggleMax("t1");
    expect(useStore.getState().maximizedId).toBe("t1");
    expect(useStore.getState().focusedPaneId).toBeNull();

    useStore.getState().focus("p2");
    expect(useStore.getState().maximizedId).toBe("t1");
  });

  test("switching from a maximized layout tab to a sibling tab keeps the group maximized", () => {
    useStore.setState({ surfaces: { w1: workspaceSurface(tabbed) } });
    useStore.getState().toggleMax("t1");
    useStore.getState().focus("p1");
    expect(useStore.getState().maximizedId).toBe("p1");
  });

  test("a tab switch the server pushes moves the maximize to the group's new active tab", () => {
    useStore.setState({ surfaces: { w1: workspaceSurface(tabbed) } });
    useStore.getState().toggleMax("t1");
    useStore.getState().applySurface(workspaceSurface({ ...tabbed, active: "p1" }), 1);
    expect(useStore.getState().maximizedId).toBe("p1");
  });

  test("a new tab that becomes active in the maximized group takes the maximize", () => {
    useStore.setState({ surfaces: { w1: workspaceSurface(tabbed) } });
    useStore.getState().toggleMax("t1");
    useStore
      .getState()
      .applySurface(
        workspaceSurface({ ...tabbed, tabs: [...tabbed.tabs, { pane: "p3" }], active: "p3" }),
        1,
      );
    useStore.getState().applyPanes("w1", [pane("p1"), pane("p2"), pane("p3")], 2);
    expect(useStore.getState().maximizedId).toBe("p3");
  });

  test("focusing a pane in another tab group restores the layout", () => {
    useStore.setState({
      panes: [pane("p1"), pane("p2"), pane("p3")],
      surfaces: {
        w1: workspaceSurface({
          type: "split",
          dir: "horizontal",
          children: [tabbed, { type: "stack", tabs: [{ pane: "p3" }], active: "p3" }],
        }),
      },
    });
    useStore.getState().toggleMax("t1");
    useStore.getState().focus("p3");
    expect(useStore.getState().maximizedId).toBeNull();
  });

  test("a dock pane maximizes too", () => {
    useStore.setState({ surfacePanes: [pane("d1", "dock:left")] });
    useStore.getState().toggleMax("d1");
    expect(useStore.getState().maximizedId).toBe("d1");
    useStore.getState().toggleMax("d1");
    expect(useStore.getState().maximizedId).toBeNull();
  });

  test("an id that names neither a pane nor a layout tab is ignored", () => {
    useStore.setState({ surfaces: { w1: workspaceSurface(tabbed) } });
    useStore.getState().toggleMax("nope");
    expect(useStore.getState().maximizedId).toBeNull();
  });

  test("a layout tab the new surface no longer holds restores the layout", () => {
    useStore.setState({ surfaces: { w1: workspaceSurface(tabbed) } });
    useStore.getState().toggleMax("t1");
    useStore
      .getState()
      .applySurface(workspaceSurface({ type: "stack", tabs: [{ pane: "p1" }], active: "p1" }), 1);
    expect(useStore.getState().maximizedId).toBeNull();
  });

  test("a layout tab in a dock surface maximizes too", () => {
    useStore.setState({
      surfaces: { "dock:left": dockSurface("left", 0, tabbed) },
    });
    useStore.getState().toggleMax("t1");
    expect(useStore.getState().maximizedId).toBe("t1");
  });

  test("switching to a sibling tab of a maximized pane tab moves the maximize to it", () => {
    useStore.setState({
      surfaces: {
        w1: workspaceSurface({
          type: "stack",
          tabs: [{ pane: "p1" }, { pane: "p2" }],
          active: "p1",
        }),
      },
    });
    useStore.getState().toggleMax("p1");
    useStore.getState().focus("p2");
    expect(useStore.getState().maximizedId).toBe("p2");
  });

  test("a pane created inside the maximized layout tab keeps the maximize", () => {
    useStore.setState({
      surfaces: {
        w1: workspaceSurface({
          type: "stack",
          tabs: [
            { pane: "p1" },
            {
              id: "t1",
              layout: { type: "stack", tabs: [{ pane: "p2" }, { pane: "p3" }], active: "p2" },
            },
          ],
          active: "t1",
        }),
      },
    });
    useStore.getState().toggleMax("t1");
    useStore.getState().applyPanes("w1", [pane("p1"), pane("p2"), pane("p3")], 1);
    expect(useStore.getState().maximizedId).toBe("t1");
  });

  test("nesting a maximized pane tab keeps the maximize on the new layout tab", () => {
    useStore.setState({
      surfaces: {
        w1: workspaceSurface({
          type: "stack",
          tabs: [{ pane: "p1" }, { pane: "p2" }],
          active: "p1",
        }),
      },
    });
    useStore.getState().toggleMax("p1");
    useStore.getState().applySurface(
      workspaceSurface({
        type: "stack",
        tabs: [
          {
            id: "t9",
            layout: { type: "stack", tabs: [{ pane: "p1" }], active: "p1" },
          },
          { pane: "p2" },
        ],
        active: "t9",
      }),
      1,
    );
    expect(useStore.getState().maximizedId).toBe("t9");
  });
});

describe("the mobile views", () => {
  const view = { history: ["p1"], index: 0 };

  test("a snapshot carries every workspace's view", () => {
    useStore.getState().applySnapshot({
      rev: 1,
      workspaces: [],
      activeWorkspaceId: "w1",
      panes: [pane("p1")],
      surfaces: {},
      mobile: { w1: view },
    });
    expect(useStore.getState().mobileViews.w1).toEqual(view);
  });

  test("a push replaces one workspace's view and leaves the others", () => {
    useStore.setState({ rev: 1, mobileViews: { w2: view } });
    useStore.getState().applyMobileView("w1", view, 2);
    expect(useStore.getState().mobileViews).toEqual({ w1: view, w2: view });
  });

  test("a stale push is ignored", () => {
    useStore.setState({ rev: 5, mobileViews: {} });
    useStore.getState().applyMobileView("w1", view, 4);
    expect(useStore.getState().mobileViews).toEqual({});
  });

  test("a phone-sized viewport switches to the mobile view", () => {
    useStore.getState().setViewportNarrow(true);
    expect(useStore.getState().shellMode).toBe("mobile");
    useStore.getState().setViewportNarrow(false);
    expect(useStore.getState().shellMode).toBe("desktop");
  });

  test("a dock pane works in the phone's workspace in the mobile view and the active one on the desktop", () => {
    const workspace = (id: string) => ({
      id,
      name: id,
      host: "local",
      icon: "folder-open",
      path: `/${id}`,
      createdAt: 0,
      updatedAt: 0,
    });
    const dockPane = pane("d1", "dock:left");
    useStore.setState({
      workspaces: [workspace("w1"), workspace("w2")],
      activeWorkspaceId: "w1",
      surfaces: { "dock:left": dockSurface("left", 0, null) },
      surfacePanes: [dockPane],
      viewportNarrow: false,
    });
    useStore.getState().setMobileDevice({ workspaceId: "w2", override: "mobile" });
    expect(fileWorkspaceId(useStore.getState(), dockPane)).toBe("w2");
    useStore.getState().setMobileDevice({ workspaceId: "w2", override: "desktop" });
    expect(fileWorkspaceId(useStore.getState(), dockPane)).toBe("w1");
  });

  test("a pinned mode wins over the viewport, including one read from storage", () => {
    useStore.getState().setViewportNarrow(false);
    useStore.getState().setMobileDevice({ workspaceId: null, override: "mobile" });
    expect(useStore.getState().shellMode).toBe("mobile");
    useStore.getState().setViewportNarrow(true);
    useStore.getState().setMobileDevice({ workspaceId: null, override: "desktop" });
    expect(useStore.getState().shellMode).toBe("desktop");
    useStore.getState().setMobileDevice({ workspaceId: null });
    expect(useStore.getState().shellMode).toBe("mobile");
  });
});

describe("surfaces", () => {
  const left = dockSurface("left", 0, {
    type: "stack" as const,
    tabs: [{ pane: "d1" }],
    active: "d1",
  });
  const top = dockSurface("top", 1, null);
  const w1 = workspaceSurface(null);
  const snapshot = {
    rev: 5,
    workspaces: [],
    activeWorkspaceId: "w1",
    panes: [],
    surfaces: { w1, "dock:left": left, "dock:top": top },
  };

  test("a snapshot carries every surface and drops a pane of an unknown surface", () => {
    const d1 = pane("d1", "dock:left");
    const p9 = pane("p9", "w1");
    const stray = pane("o1", "w2");
    useStore.getState().applySnapshot({ ...snapshot, panes: [d1, p9, stray] });
    expect(useStore.getState().surfaces).toEqual(snapshot.surfaces);
    expect(useStore.getState().panes.map((entry) => entry.id)).toEqual(["p9"]);
    expect(useStore.getState().surfacePanes.map((entry) => entry.id)).toEqual(["d1"]);
  });

  test("a snapshot's dock panes are those on a dock surface", () => {
    const surfaces = { ...snapshot.surfaces, w2: workspaceSurface(null, "w2") };
    useStore.getState().applySnapshot({
      ...snapshot,
      surfaces,
      panes: [pane("d1", "dock:left"), pane("p9"), pane("o1", "w2")],
    });
    expect(useStore.getState().surfacePanes.map((entry) => entry.id)).toEqual(["d1"]);
    expect(useStore.getState().panes.map((entry) => entry.id)).toEqual(["p9"]);
    expect(useStore.getState().panesByWorkspace.w2?.map((entry) => entry.id)).toEqual(["o1"]);
  });

  test("a snapshot without panes of a surface empties them", () => {
    useStore.setState({ surfacePanes: [pane("d1", "dock:left")] });
    useStore.getState().applySnapshot(snapshot);
    expect(useStore.getState().surfacePanes).toEqual([]);
    expect(useStore.getState().panes).toEqual([]);
  });

  test("applySurface replaces one surface, ignoring a stale revision", () => {
    useStore.setState({ rev: 5, surfaces: snapshot.surfaces });
    useStore.getState().applySurface({ ...left, size: 300 }, 6);
    expect(useStore.getState().surfaces["dock:left"]).toEqual({ ...left, size: 300 });
    useStore.getState().applySurface(left, 4);
    expect(useStore.getState().surfaces["dock:left"]).toEqual({ ...left, size: 300 });
    expect(useStore.getState().rev).toBe(6);
  });

  test("applySurfaceRemoved drops a surface and its panes, ignoring a stale revision", () => {
    useStore.setState({
      rev: 5,
      surfaces: { ...snapshot.surfaces, w2: workspaceSurface(null, "w2") },
      panesByWorkspace: { w2: [pane("o1", "w2")] },
    });
    useStore.getState().applySurfaceRemoved("w2", 4);
    expect(useStore.getState().surfaces.w2).toBeDefined();
    useStore.getState().applySurfaceRemoved("w2", 6);
    expect(useStore.getState().surfaces.w2).toBeUndefined();
    expect(useStore.getState().panesByWorkspace.w2).toBeUndefined();
  });

  test("a pane push for a dock surface replaces only that side's panes", () => {
    useStore.setState({
      rev: 5,
      surfaces: snapshot.surfaces,
      surfacePanes: [pane("d1", "dock:left"), pane("t1", "dock:top")],
    });
    useStore.getState().applyPanes("dock:left", [pane("d2", "dock:left")], 6);
    expect(useStore.getState().surfacePanes.map((entry) => entry.id)).toEqual(["d2", "t1"]);
  });

  test("a pane push for the active workspace's surface keeps the dock's panes", () => {
    useStore.setState({
      rev: 5,
      surfaces: snapshot.surfaces,
      surfacePanes: [pane("d1", "dock:left")],
    });
    useStore.getState().applyPanes("w1", [pane("p9")], 6);
    expect(useStore.getState().panes.map((entry) => entry.id)).toEqual(["p9"]);
    expect(useStore.getState().surfacePanes.map((entry) => entry.id)).toEqual(["d1"]);
  });

  test("a pane of a dock surface that is gone drops its view", () => {
    useStore.setState({
      rev: 5,
      surfaces: snapshot.surfaces,
      surfacePanes: [pane("d1", "dock:left")],
      views: { d1: { view: {} } },
    });
    useStore.getState().applyPanes("dock:left", [], 6);
    expect(useStore.getState().views.d1).toBeUndefined();
  });

  test("a dock pane is reachable by id next to the workspace's panes", () => {
    useStore.setState({ surfacePanes: [pane("d1", "dock:left")] });
    expect(useStore.getState().surfacePanes.find((entry) => entry.id === "d1")?.id).toBe("d1");
  });
});

describe("floats", () => {
  const surfaces = {
    w1: workspaceSurface(null),
    "dock:left": dockSurface("left", 0, null),
    f_a: floatSurface("f_a", 2),
    f_b: floatSurface("f_b", 1),
  };

  test("a snapshot puts the panes of floats after the dock's, back to front", () => {
    useStore.getState().applySnapshot({
      rev: 1,
      workspaces: [],
      activeWorkspaceId: "w1",
      surfaces,
      panes: [pane("a1", "f_a"), pane("d1", "dock:left"), pane("b1", "f_b"), pane("p9")],
    });
    expect(useStore.getState().surfacePanes.map((entry) => entry.id)).toEqual(["d1", "b1", "a1"]);
    expect(useStore.getState().panes.map((entry) => entry.id)).toEqual(["p9"]);
  });

  test("floatSurfaces orders the windows by z", () => {
    useStore.setState({ surfaces });
    expect(floatSurfaces(useStore.getState()).map((float) => float.id)).toEqual(["f_b", "f_a"]);
  });

  test("a float's panes replace that float's share of surfacePanes", () => {
    useStore.setState({
      surfaces,
      surfacePanes: [pane("d1", "dock:left"), pane("b1", "f_b"), pane("a1", "f_a")],
    });
    useStore.getState().applyPanes("f_b", [pane("b2", "f_b")], 2);
    expect(useStore.getState().surfacePanes.map((entry) => entry.id)).toEqual(["d1", "b2", "a1"]);
    expect(useStore.getState().panesByWorkspace.f_b).toBeUndefined();
  });

  test("raising a float reorders its panes to the front", () => {
    useStore.setState({ surfaces, surfacePanes: [pane("b1", "f_b"), pane("a1", "f_a")] });
    useStore.getState().applySurface(floatSurface("f_b", 3), 2);
    expect(useStore.getState().surfacePanes.map((entry) => entry.id)).toEqual(["a1", "b1"]);
  });

  test("a removed float takes its panes and views with it", () => {
    useStore.setState({
      surfaces,
      surfacePanes: [pane("a1", "f_a"), pane("d1", "dock:left")],
      views: { a1: { view: { n: 1 } } },
    });
    useStore.getState().applySurfaceRemoved("f_a", 2);
    expect(useStore.getState().surfacePanes.map((entry) => entry.id)).toEqual(["d1"]);
    expect(useStore.getState().views.a1).toBeUndefined();
  });
});

describe("layout error", () => {
  const error = {
    surfaceId: "w1",
    message: "layout for workspace w1 is unreadable: bad json; reset the layout to recover",
  };
  const empty = { rev: 1, workspaces: [], activeWorkspaceId: "w1", panes: [], surfaces: {} };

  test("a snapshot carries the unreadable layout's error", () => {
    useStore.getState().applySnapshot({ ...empty, layoutError: error });
    expect(useStore.getState().layoutError).toEqual(error);
  });

  test("a snapshot of a readable layout clears it", () => {
    useStore.setState({ layoutError: error });
    useStore.getState().applySnapshot({ ...empty, rev: 2 });
    expect(useStore.getState().layoutError).toBeNull();
  });

  test("a surface push carrying an error sets it", () => {
    useStore.getState().applySurface(workspaceSurface(null), 3, error);
    expect(useStore.getState().layoutError).toEqual(error);
  });

  test("a surface push without an error clears that surface's error", () => {
    useStore.setState({ layoutError: error, rev: 3 });
    useStore.getState().applySurface(workspaceSurface(null), 4);
    expect(useStore.getState().layoutError).toBeNull();
  });

  test("a surface push for another surface keeps it", () => {
    useStore.setState({ layoutError: error, rev: 3 });
    useStore.getState().applySurface(workspaceSurface(null, "w2"), 4);
    expect(useStore.getState().layoutError).toEqual(error);
  });

  test("removing the surface clears its error", () => {
    useStore.setState({ layoutError: error, rev: 3 });
    useStore.getState().applySurfaceRemoved("w1", 4);
    expect(useStore.getState().layoutError).toBeNull();
  });
});

describe("last focused work pane", () => {
  beforeEach(() => {
    useStore.setState({
      panes: [pane("p1"), pane("p2")],
      surfacePanes: [pane("d1", "dock:left"), pane("pf", "f_1"), searchPane("palette", "f_2")],
      surfaces: { f_1: floatSurface("f_1", 1), f_2: floatSurface("f_2", 2) },
      focusedPaneId: null,
      lastWorkFocusId: null,
    });
  });

  test("focusing a workspace pane, a dock pane or a pane of a float remembers it", () => {
    useStore.getState().focus("p1");
    expect(useStore.getState().lastWorkFocusId).toBe("p1");
    useStore.getState().focus("d1");
    expect(useStore.getState().lastWorkFocusId).toBe("d1");
    useStore.getState().focus("pf");
    expect(useStore.getState().lastWorkFocusId).toBe("pf");
  });

  test("focusing the search palette keeps the last work pane", () => {
    useStore.getState().focus("pf");
    useStore.getState().focus("palette");
    expect(useStore.getState().focusedPaneId).toBe("palette");
    expect(useStore.getState().lastWorkFocusId).toBe("pf");
  });

  test("clearing focus, or focusing an unknown pane, keeps it too", () => {
    useStore.getState().focus("p1");
    useStore.getState().focus(null);
    useStore.getState().focus("missing");
    expect(useStore.getState().lastWorkFocusId).toBe("p1");
  });
});
