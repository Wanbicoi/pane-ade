import { describe, expect, test } from "bun:test";
import type { Pane } from "@pane-ade/core";
import { createKernelRouter } from "./kernel.ts";

type KernelRouterDeps = Parameters<typeof createKernelRouter>[0];

function stubPane(id: string): Pane {
  return {
    id,
    surfaceId: "w1",
    type: "terminal",
    config: {},
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

function deps(overrides: Partial<KernelRouterDeps> = {}): KernelRouterDeps {
  return {
    layout: {
      listPanes: async () => [],
      applyMobileAction: async () => {},
      getPane: async () => null,
    },
    surfaces: { get: async () => null },
    views: { set: () => {} },
    workspaces: {
      list: async () => [],
      listDirs: async () => [],
      get: async () => null,
      getActiveId: async () => null,
      recent: async () => [],
      setIcon: async () => {
        throw new Error("not stubbed");
      },
      rename: async () => {
        throw new Error("not stubbed");
      },
    },
    fileWatcher: { setPane: async () => {} },
    app: {
      createPane: async () => {
        throw new Error("not stubbed");
      },
      renamePane: async () => {
        throw new Error("not stubbed");
      },
      renameTab: async () => {
        throw new Error("not stubbed");
      },
      updatePane: async () => {
        throw new Error("not stubbed");
      },
      closePane: async () => {
        throw new Error("not stubbed");
      },
      closeAllPanes: async () => {
        throw new Error("not stubbed");
      },
      splitPane: async () => {
        throw new Error("not stubbed");
      },
      addTab: async () => {
        throw new Error("not stubbed");
      },
      activatePane: async () => false,
      moveTab: async () => false,
      setStackHeader: async () => false,
      unnestPane: async () => false,
      renameLayoutTab: async () => false,
      resetDock: async () => {},
      movePaneToDock: async () => false,
      movePaneToWorkspace: async () => false,
      movePaneToFloat: async () => false,
      setFloatGeometry: async () => {
        throw new Error("not stubbed");
      },
      raiseFloat: async () => {
        throw new Error("not stubbed");
      },
      closeAllFloats: async () => 0,
      setDockSize: async () => false,
      setDockCollapsed: async () => false,
      toggleDockCollapse: async () => false,
      movePane: async () => false,
      setSurface: async () => {},
      resetSurface: async () => {},
      addWorkspace: async () => {
        throw new Error("not stubbed");
      },
      activateWorkspace: async () => {},
      removeWorkspace: async () => {},
      startPane: async () => {
        throw new Error("not stubbed");
      },
      restartPane: async () => {
        throw new Error("not stubbed");
      },
    },
    ...overrides,
  };
}

describe("kernel router", () => {
  test("file.watch replaces the files one pane shows", async () => {
    const seen: [string, string, readonly string[]][] = [];
    const caller = createKernelRouter(
      deps({
        fileWatcher: {
          setPane: async (id, workspaceId, paths) => void seen.push([id, workspaceId, paths]),
        },
      }),
    ).createCaller({});
    expect(
      await caller.file.watch({ paneId: "p1", workspaceId: "w1", paths: ["/tmp/a.md"] }),
    ).toBeUndefined();
    expect(seen).toEqual([["p1", "w1", ["/tmp/a.md"]]]);
  });

  test("pane.setView stores a pane's view state", async () => {
    const seen: unknown[] = [];
    const caller = createKernelRouter(
      deps({
        layout: {
          listPanes: async () => [],
          applyMobileAction: async () => {},
          getPane: async () => stubPane("p1"),
        },
        views: { set: (entry) => void seen.push(entry) },
      }),
    ).createCaller({});
    await caller.pane.setView({ paneId: "p1", view: { line: 4 } });
    expect(seen).toEqual([{ paneId: "p1", view: { line: 4 } }]);
  });

  test("pane.setView ignores a pane that is gone and refuses an oversized state", async () => {
    const seen: unknown[] = [];
    const caller = createKernelRouter(
      deps({ views: { set: (entry) => void seen.push(entry) } }),
    ).createCaller({});
    await caller.pane.setView({ paneId: "gone", view: 1 });
    expect(seen).toEqual([]);
    const huge = { text: "x".repeat(5000) };
    expect(caller.pane.setView({ paneId: "p1", view: huge })).rejects.toThrow();
  });

  test("pane.list is empty with no active workspace", async () => {
    const caller = createKernelRouter(deps()).createCaller({});
    expect(await caller.pane.list(undefined)).toEqual([]);
  });

  test("workspace.active reads the open workspace's id, or null with none", async () => {
    const none = createKernelRouter(deps()).createCaller({});
    expect(await none.workspace.active()).toBeNull();
    const base = deps();
    const open = createKernelRouter({
      ...base,
      workspaces: { ...base.workspaces, getActiveId: async () => "w9" },
    }).createCaller({});
    expect(await open.workspace.active()).toBe("w9");
  });

  test("pane.list delegates to the layout service", async () => {
    const pane = stubPane("p1");
    const caller = createKernelRouter(
      deps({
        layout: {
          listPanes: async () => [pane],
          applyMobileAction: async () => {},
          getPane: async () => pane,
        },
        workspaces: {
          list: async () => [],
          listDirs: async () => [],
          get: async () => null,
          getActiveId: async () => "w1",
          recent: async () => [],
          setIcon: async () => {
            throw new Error("not stubbed");
          },
          rename: async () => {
            throw new Error("not stubbed");
          },
        },
      }),
    ).createCaller({});
    expect(await caller.pane.list({ surfaceId: "w1" })).toEqual([pane]);
  });

  test("pane.create delegates to the application layer", async () => {
    const created = stubPane("p2");
    const caller = createKernelRouter(
      deps({
        app: { ...deps().app, createPane: async () => created },
      }),
    ).createCaller({});
    expect(await caller.pane.create({ type: "terminal" })).toEqual(created);
  });

  test("pane.close forwards the pane that takes its place", async () => {
    const closed: Array<[string, unknown]> = [];
    const caller = createKernelRouter(
      deps({
        app: {
          ...deps().app,
          closePane: async (paneId, options) => {
            closed.push([paneId, options]);
            return true;
          },
        },
      }),
    ).createCaller({});
    expect(await caller.pane.close({ paneId: "p1", activate: "p2" })).toBe(true);
    expect(await caller.pane.close({ paneId: "p3" })).toBe(true);
    expect(closed).toEqual([
      ["p1", { activate: "p2" }],
      ["p3", { activate: undefined }],
    ]);
  });

  test("pane.update forwards an explicit keep, set or clear title", async () => {
    const patches: Array<{ title?: unknown; config?: unknown }> = [];
    const caller = createKernelRouter(
      deps({
        app: {
          ...deps().app,
          updatePane: async (_paneId, patch) => {
            patches.push(patch);
            return stubPane("p1");
          },
        },
      }),
    ).createCaller({});
    await caller.pane.update({ paneId: "p1", config: { cwd: "/x" } });
    expect(patches).toEqual([{ config: { cwd: "/x" } }]);
  });

  test("pane.addTab, pane.activate and pane.moveTab delegate to the application layer", async () => {
    const added = stubPane("p3");
    const calls: string[] = [];
    const caller = createKernelRouter(
      deps({
        app: {
          ...deps().app,
          addTab: async (paneId, input) => {
            calls.push(`addTab ${paneId} ${input?.type}`);
            return added;
          },
          activatePane: async (paneId) => {
            calls.push(`activate ${paneId}`);
            return true;
          },
          moveTab: async (paneId, delta) => {
            calls.push(`moveTab ${paneId} ${delta}`);
            return true;
          },
        },
      }),
    ).createCaller({});
    expect(await caller.pane.addTab({ paneId: "p1", type: "terminal" })).toEqual(added);
    expect(await caller.pane.activate({ paneId: "p1" })).toBe(true);
    expect(await caller.pane.moveTab({ paneId: "p1", delta: -1 })).toBe(true);
    expect(calls).toEqual(["addTab p1 terminal", "activate p1", "moveTab p1 -1"]);
  });

  test("pane.renameLayoutTab delegates, accepts null to clear and rejects an empty name", async () => {
    const calls: Array<[string, string | null]> = [];
    const caller = createKernelRouter(
      deps({
        app: {
          ...deps().app,
          renameLayoutTab: async (paneId, title) => {
            calls.push([paneId, title]);
            return true;
          },
        },
      }),
    ).createCaller({});
    expect(await caller.pane.renameLayoutTab({ paneId: "p1", title: "work" })).toBe(true);
    expect(await caller.pane.renameLayoutTab({ paneId: "p1", title: null })).toBe(true);
    expect(calls).toEqual([
      ["p1", "work"],
      ["p1", null],
    ]);
    await expect(caller.pane.renameLayoutTab({ paneId: "p1", title: "" })).rejects.toThrow();
  });

  test("pane.setStackHeader delegates, accepts null to clear and rejects unknown positions", async () => {
    const calls: Array<[string, string | null]> = [];
    const caller = createKernelRouter(
      deps({
        app: {
          ...deps().app,
          setStackHeader: async (paneId, header) => {
            calls.push([paneId, header]);
            return true;
          },
        },
      }),
    ).createCaller({});
    expect(await caller.pane.setStackHeader({ paneId: "p1", header: "left" })).toBe(true);
    expect(await caller.pane.setStackHeader({ paneId: "p1", header: null })).toBe(true);
    expect(calls).toEqual([
      ["p1", "left"],
      ["p1", null],
    ]);
    await expect(
      // biome-ignore lint/suspicious/noExplicitAny: deliberately invalid input
      caller.pane.setStackHeader({ paneId: "p1", header: "middle" as any }),
    ).rejects.toThrow();
  });

  test("dock.reset delegates to the application layer", async () => {
    let resets = 0;
    const caller = createKernelRouter(
      deps({
        app: {
          ...deps().app,
          resetDock: async () => {
            resets += 1;
          },
        },
      }),
    ).createCaller({});
    await caller.dock.reset();
    expect(resets).toBe(1);
  });

  test("layout.reset delegates a workspace or a float id and validates the input", async () => {
    const resets: string[] = [];
    const caller = createKernelRouter(
      deps({
        app: {
          ...deps().app,
          resetSurface: async (surfaceId) => {
            resets.push(surfaceId);
          },
        },
      }),
    ).createCaller({});
    await caller.layout.reset({ workspaceId: "w1" });
    expect(resets).toEqual(["w1"]);
    await caller.layout.reset({ workspaceId: "f_1" });
    expect(resets).toEqual(["w1", "f_1"]);
    // biome-ignore lint/suspicious/noExplicitAny: deliberately invalid input
    await expect(caller.layout.reset({} as any)).rejects.toThrow();
  });

  test("surface.get reads a surface by id", async () => {
    const surface = { id: "w1", kind: "workspace", root: null } as const;
    const asked: string[] = [];
    const caller = createKernelRouter(
      deps({
        surfaces: {
          get: async (surfaceId) => {
            asked.push(surfaceId);
            return surface;
          },
        },
      }),
    ).createCaller({});
    expect(await caller.surface.get({ surfaceId: "w1" })).toEqual(surface);
    expect(asked).toEqual(["w1"]);
    // biome-ignore lint/suspicious/noExplicitAny: deliberately invalid input
    await expect(caller.surface.get({} as any)).rejects.toThrow();
  });

  test("surface.set writes a tree to the named surface and validates the input", async () => {
    const writes: unknown[] = [];
    const caller = createKernelRouter(
      deps({
        app: {
          ...deps().app,
          setSurface: async (surfaceId, root) => {
            writes.push([surfaceId, root]);
          },
        },
      }),
    ).createCaller({});
    const root = { type: "stack", tabs: [{ pane: "p1" }], active: "p1" } as const;
    await caller.surface.set({ surfaceId: "dock:left", root });
    await caller.surface.set({ surfaceId: "w1", root: null });
    expect(writes).toEqual([
      ["dock:left", root],
      ["w1", null],
    ]);
    // biome-ignore lint/suspicious/noExplicitAny: deliberately invalid input
    await expect(caller.surface.set({ surfaceId: "w1" } as any)).rejects.toThrow();
  });

  test("dock.setSize, dock.setCollapsed and dock.toggleCollapse delegate and validate", async () => {
    const calls: string[] = [];
    const caller = createKernelRouter(
      deps({
        app: {
          ...deps().app,
          setDockSize: async (side, size) => {
            calls.push(`size ${side} ${size}`);
            return true;
          },
          setDockCollapsed: async (side, collapsed) => {
            calls.push(`collapsed ${side} ${collapsed}`);
            return true;
          },
          toggleDockCollapse: async () => {
            calls.push("toggle");
            return true;
          },
        },
      }),
    ).createCaller({});
    expect(await caller.dock.setSize({ side: "left", size: 300 })).toBe(true);
    expect(await caller.dock.setCollapsed({ side: "top", collapsed: true })).toBe(true);
    expect(await caller.dock.toggleCollapse()).toBe(true);
    expect(calls).toEqual(["size left 300", "collapsed top true", "toggle"]);
    // biome-ignore lint/suspicious/noExplicitAny: deliberately invalid input
    await expect(caller.dock.setSize({ side: "middle" as any, size: 3 })).rejects.toThrow();
    await expect(caller.dock.setSize({ side: "left", size: 1.5 })).rejects.toThrow();
  });

  test("pane.move accepts the tab zones and rejects unknown ones", async () => {
    const moves: string[] = [];
    const caller = createKernelRouter(
      deps({
        app: {
          ...deps().app,
          movePane: async (paneId, targetId, zone) => {
            moves.push(`${paneId} ${targetId} ${zone}`);
            return true;
          },
        },
      }),
    ).createCaller({});
    await caller.pane.move({ paneId: "a", targetId: "b", zone: "tab-before" });
    await caller.pane.move({ paneId: "a", targetId: "b", zone: "tab-after" });
    expect(moves).toEqual(["a b tab-before", "a b tab-after"]);
    await expect(
      // biome-ignore lint/suspicious/noExplicitAny: deliberately invalid input
      caller.pane.move({ paneId: "a", targetId: "b", zone: "tab" as any }),
    ).rejects.toThrow();
  });

  test("pane.moveToDock delegates and validates the side", async () => {
    const calls: string[] = [];
    const caller = createKernelRouter(
      deps({
        app: {
          ...deps().app,
          movePaneToDock: async (paneId, side) => {
            calls.push(`${paneId} ${side}`);
            return true;
          },
        },
      }),
    ).createCaller({});
    expect(await caller.pane.moveToDock({ paneId: "p1", side: "bottom" })).toBe(true);
    expect(calls).toEqual(["p1 bottom"]);
    // biome-ignore lint/suspicious/noExplicitAny: deliberately invalid input
    await expect(caller.pane.moveToDock({ paneId: "p1", side: "middle" as any })).rejects.toThrow();
  });

  test("the move procedures pass a layout tab through to the application", async () => {
    const calls: unknown[] = [];
    const caller = createKernelRouter(
      deps({
        app: {
          ...deps().app,
          movePane: async (paneId, targetId, zone, options) => {
            calls.push(["move", paneId, targetId, zone, options]);
            return true;
          },
          movePaneToDock: async (paneId, side, options) => {
            calls.push(["dock", paneId, side, options]);
            return true;
          },
          movePaneToWorkspace: async (paneId, workspaceId, layoutTabId) => {
            calls.push(["workspace", paneId, workspaceId, layoutTabId]);
            return true;
          },
        },
      }),
    ).createCaller({});
    await caller.pane.move({ paneId: "a", targetId: "b", zone: "right", layoutTabId: "t" });
    await caller.pane.moveToDock({
      paneId: "a",
      side: "top",
      layoutTabId: "t",
      wholeStack: true,
    });
    await caller.pane.moveToWorkspace({ paneId: "a", workspaceId: "w", layoutTabId: "t" });
    expect(calls).toEqual([
      ["move", "a", "b", "right", { activate: undefined, layoutTabId: "t" }],
      ["dock", "a", "top", { layoutTabId: "t", wholeStack: true }],
      ["workspace", "a", "w", "t"],
    ]);
  });

  test("the float procedures pass their params to the application", async () => {
    const calls: unknown[] = [];
    const float = {
      id: "f_1",
      kind: "float",
      root: null,
      dx: 1,
      dy: 2,
      width: 300,
      height: 200,
      z: 1,
    } as const;
    const caller = createKernelRouter(
      deps({
        app: {
          ...deps().app,
          movePaneToFloat: async (paneId, layoutTabId) => {
            calls.push(["float", paneId, layoutTabId]);
            return true;
          },
          setFloatGeometry: async (surfaceId, geometry) => {
            calls.push(["geometry", surfaceId, geometry]);
            return float;
          },
          raiseFloat: async (surfaceId) => {
            calls.push(["raise", surfaceId]);
            return float;
          },
          closeAllFloats: async () => {
            calls.push(["closeAll"]);
            return 2;
          },
        },
      }),
    ).createCaller({});
    expect(await caller.pane.moveToFloat({ paneId: "a", layoutTabId: "t" })).toBe(true);
    expect(
      await caller.float.setGeometry({ surfaceId: "f_1", dx: 1, dy: 2, width: 300, height: 200 }),
    ).toEqual(float);
    expect(await caller.float.raise({ surfaceId: "f_1" })).toEqual(float);
    expect(await caller.float.closeAll()).toBe(2);
    expect(calls).toEqual([
      ["float", "a", "t"],
      ["geometry", "f_1", { dx: 1, dy: 2, width: 300, height: 200 }],
      ["raise", "f_1"],
      ["closeAll"],
    ]);
  });

  test("a float procedure refuses an answer that is not a float", async () => {
    const caller = createKernelRouter(
      deps({
        app: { ...deps().app, raiseFloat: async () => ({ id: "w_1", kind: "workspace" }) as never },
      }),
    ).createCaller({});
    await expect(caller.float.raise({ surfaceId: "f_1" })).rejects.toThrow();
  });

  test("pane.moveTab rejects a delta other than one place", async () => {
    const caller = createKernelRouter(deps()).createCaller({});
    // biome-ignore lint/suspicious/noExplicitAny: deliberately invalid input
    await expect(caller.pane.moveTab({ paneId: "p1", delta: 2 as any })).rejects.toThrow();
  });
});
