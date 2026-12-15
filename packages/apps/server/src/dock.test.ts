import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadPaneAdeConfig } from "@pane-ade/composition/server";
import { ConfigService } from "@pane-ade/config";
import { type LayoutNode, panesOf, stacksOf, tabKey } from "@pane-ade/core";
import { addLogSink, configureLogging } from "@pane-ade/core/logger";
import { createServices, type PaneAdeServices, shutdownServices } from "./services.ts";
import { buildSnapshot, readSurface } from "./snapshot.ts";
import { removeScratch } from "./test-dir.ts";
import { corruptSurface, dockOf, dockPanes, rootOf } from "./test-surfaces.ts";

function paneIdsIn(
  stack: { tabs: readonly ({ pane: string } | { id: string })[] } | null | undefined,
): string[] {
  return (stack?.tabs ?? []).flatMap((tab) => ("pane" in tab ? [tab.pane] : []));
}

const firstStack = (node: LayoutNode | null | undefined) => stacksOf(node)[0] ?? null;

// NOTE: Every test boots the composed services, child-process panes included, which is slow
// when the machine is busy running the rest of the gate.
setDefaultTimeout(30_000);

let dir: string;
let services: PaneAdeServices | null = null;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pane-ade-dock-"));
});

afterEach(async () => {
  if (services) await shutdownServices(services);
  services = null;
  await removeScratch(dir);
});

async function start(layout: unknown): Promise<PaneAdeServices> {
  writeFileSync(join(dir, "config.json"), JSON.stringify({ layout }));
  const config = loadPaneAdeConfig({
    path: join(dir, "config.json"),
    overrides: { database: join(dir, "pane-ade.db") },
  });
  const configService = new ConfigService({ initial: config, reload: { load: () => config } });
  return createServices(configService);
}

const DOCK = { dock: [{ side: "left", panes: ["workspaces"] }] };

describe("the dock in the composed server", () => {
  test("is seeded from layout.dock at startup and shipped in the snapshot", async () => {
    services = await start(DOCK);
    const left = (await dockOf(services)).sides.find((entry) => entry.side === "left");
    expect(paneIdsIn(firstStack(left?.root))).toHaveLength(1);
    const panes = await dockPanes(services);
    expect(panes.map((pane) => pane.type)).toEqual(["workspaces"]);

    const snapshot = await buildSnapshot(services);
    const sides = Object.values(snapshot.surfaces).filter((surface) => surface.kind === "dock");
    expect(sides.sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      (await dockOf(services)).sides.sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect(snapshot.panes.map((pane) => pane.id)).toEqual(panes.map((pane) => pane.id));
  });

  test("never appears as a workspace and does not disturb the active one", async () => {
    services = await start(DOCK);
    expect(await services.workspaces.list()).toEqual([]);
    const workspace = await services.workspaces.add(dir);
    expect(await services.workspaces.getActiveId()).toBe(workspace.id);
    const panes = (await buildSnapshot(services)).panes;
    expect(panes.every((pane) => pane.surfaceId.startsWith("dock:"))).toBe(true);
  });

  test("a restart keeps the record and does not seed again", async () => {
    services = await start(DOCK);
    const first = (await dockPanes(services)).map((pane) => pane.id);
    await shutdownServices(services);
    services = await start(DOCK);
    expect((await dockPanes(services)).map((pane) => pane.id)).toEqual(first);
  });

  test("the first seed adopts an existing pane of the type instead of duplicating it", async () => {
    services = await start({ dock: [] });
    const app = services.application;
    const workspace = await services.workspaces.add(dir);
    const existing = await app.createPane({ surfaceId: workspace.id, type: "workspaces" });
    // As if the dock had never been seeded, the way an upgraded install looks.
    await services.db.deleteFrom("surfaces").where("kind", "=", "dock").execute();
    await shutdownServices(services);

    services = await start({ dock: [{ side: "left", panes: ["workspaces"] }] });
    const left = firstStack(
      (await dockOf(services)).sides.find((entry) => entry.side === "left")?.root,
    );
    expect(paneIdsIn(left)).toEqual([existing.id]);
    expect((await services.layout.getPane(existing.id))?.surfaceId).toBe("dock:left");
    expect(await rootOf(services, workspace.id)).toBeNull();
    expect(await dockPanes(services)).toHaveLength(1);
  });

  test("without layout.dock the dock holds a bar on its top side", async () => {
    services = await start({});
    const top = (await dockOf(services)).sides.find((entry) => entry.side === "top");
    expect(paneIdsIn(firstStack(top?.root))).toHaveLength(1);
    const panes = await dockPanes(services);
    expect(panes.map((pane) => pane.type)).toEqual(["bar"]);
    // The entries are composed in the browser from the command registry.
    expect(panes[0]?.config).toEqual({});
  });

  test("an explicit empty dock seeds nothing", async () => {
    services = await start({ dock: [] });
    const state = await dockOf(services);
    expect(state.sides.every((entry) => entry.root === null)).toBe(true);
    expect(await dockPanes(services)).toEqual([]);
  });
});

describe("tab operations on dock panes go through the application", () => {
  const TWO = { dock: [{ side: "left", panes: ["workspaces", "workspaces"] }] };

  async function twoTabs() {
    services = await start(TWO);
    const app = services.application;
    const stack = () =>
      dockOf(services).then((state) =>
        firstStack(state.sides.find((entry) => entry.side === "left")?.root),
      );
    const paneIds = (paneIdsIn(await stack()) ?? []) as [string, string];
    const [first, second] = paneIds;
    return { app, stack, first, second };
  }

  test("pane.activate switches the dock stack's active tab", async () => {
    const { app, stack, second } = await twoTabs();
    expect(await app.activatePane(second)).toBe(true);
    expect((await stack())?.active).toBe(second);
  });

  test("pane.moveTab reorders the dock stack", async () => {
    const { app, stack, first, second } = await twoTabs();
    expect(await app.moveTab(first, 1)).toBe(true);
    expect(paneIdsIn(await stack())).toEqual([second, first]);
  });

  test("pane.setStackHeader sets the dock stack's header", async () => {
    const { app, stack, first } = await twoTabs();
    expect(await app.setStackHeader(first, "bottom")).toBe(true);
    expect((await stack())?.header).toBe("bottom");
  });

  test("closing a dock pane removes it from its stack", async () => {
    const { app, stack, first, second } = await twoTabs();
    expect(await app.closePane(first)).toBe(true);
    expect(paneIdsIn(await stack())).toEqual([second]);
  });

  test("closing a pane traces its hooks before the row goes", async () => {
    const { app, first } = await twoTabs();
    const lines: string[] = [];
    configureLogging({ namespaces: { server: "debug", layout: "debug" } });
    const off = addLogSink(({ message, fields }) => {
      if (fields?.paneId === first) lines.push(message);
    });
    try {
      expect(await app.closePane(first)).toBe(true);
    } finally {
      off();
      configureLogging({ level: "info", namespaces: {} });
    }
    expect(lines).toEqual(["pane.close-hooks", "pane.close-hooks-done", "pane.removed"]);
  });

  test("a tab can be added beside a dock pane", async () => {
    const { app, stack, first, second } = await twoTabs();
    const added = await app.addTab(first);
    expect(added?.surfaceId).toBe("dock:left");
    expect(paneIdsIn(await stack())).toEqual([first, added?.id as string, second]);
    expect((await stack())?.active).toBe(added?.id);
  });

  test("a dock pane can be split, and the new pane lands beside it in the dock", async () => {
    const { app, first } = await twoTabs();
    const split = await app.splitPane(first, "horizontal");
    expect(split?.surfaceId).toBe("dock:left");
    const left = (await dockOf(services))?.sides.find((entry) => entry.side === "left");
    expect(left?.root?.type).toBe("split");
    expect(paneIdsIn(stacksOf(left?.root)[1])).toEqual([split?.id as string]);
  });

  test("a tab cannot be added beside the bar", async () => {
    services = await start({});
    const [bar] = await dockPanes(services);
    await expect(services.application.addTab(bar?.id as string)).rejects.toThrow(
      /fixed-size pane cannot hold tabs/,
    );
  });

  test("resetting the dock closes its panes and seeds it again from config", async () => {
    const { app, stack, first } = await twoTabs();
    await app.resetDock();
    const after = await stack();
    expect(paneIdsIn(after)).toHaveLength(2);
    expect(paneIdsIn(after)).not.toContain(first);
  });
});

describe("dock panes follow the active workspace", () => {
  const ONE = { dock: [{ side: "left", panes: ["workspaces"] }] };

  async function withRecordingRuntime() {
    services = await start(ONE);
    const seen: Array<{ method: string; workspaceId: string }> = [];
    (services.paneRuntimes as Record<string, unknown>).workspaces = {
      type: "workspaces",
      start: async (pane: { surfaceId: string }) => {
        seen.push({ method: "start", workspaceId: pane.surfaceId });
        return undefined;
      },
      restart: async (pane: { surfaceId: string }) => {
        seen.push({ method: "restart", workspaceId: pane.surfaceId });
        return undefined;
      },
    };
    const first = await services.workspaces.add(dir);
    const otherDir = join(dir, "other");
    mkdirSync(otherDir);
    const second = await services.workspaces.add(otherDir);
    const left = (await dockOf(services)).sides.find((entry) => entry.side === "left");
    return {
      app: services.application,
      seen,
      first,
      second,
      paneId: firstStack(left?.root)?.active as string,
    };
  }

  test("a dock pane starts in the workspace that is active now", async () => {
    const { app, seen, first, paneId } = await withRecordingRuntime();
    await app.startPane(paneId, {} as never);
    expect(seen).toEqual([{ method: "start", workspaceId: first.id }]);
  });

  test("after switching workspace the same pane restarts in the new one", async () => {
    const { app, seen, second, paneId } = await withRecordingRuntime();
    await app.activateWorkspace(second.id);
    await app.restartPane(paneId);
    expect(seen).toEqual([{ method: "restart", workspaceId: second.id }]);
  });

  test("a dock pane starts in the workspace its caller works in, not the active one", async () => {
    const { app, seen, first, second, paneId } = await withRecordingRuntime();
    expect(first.id).not.toBe(second.id);
    await app.startPane(paneId, {} as never, { workspaceId: first.id });
    await app.restartPane(paneId, { workspaceId: first.id });
    expect(seen).toEqual([
      { method: "start", workspaceId: first.id },
      { method: "restart", workspaceId: first.id },
    ]);
  });

  test("a caller's workspace that does not exist is refused", async () => {
    const { app, paneId } = await withRecordingRuntime();
    await expect(app.startPane(paneId, {} as never, { workspaceId: "ws_gone" })).rejects.toThrow(
      "workspace not found: ws_gone",
    );
  });

  test("with no active workspace a dock pane cannot start", async () => {
    services = await start(ONE);
    (services.paneRuntimes as Record<string, unknown>).workspaces = {
      type: "workspaces",
      start: async () => undefined,
    };
    const left = (await dockOf(services)).sides.find((entry) => entry.side === "left");
    await expect(
      services.application.startPane(firstStack(left?.root)?.active as string, {} as never),
    ).rejects.toThrow(/no active workspace/);
  });
});

describe("moving panes between the workspace and the dock", () => {
  const TWO = { dock: [{ side: "left", panes: ["workspaces", "workspaces"] }] };

  async function ready() {
    services = await start(TWO);
    const app = services.application;
    const workspace = await services.workspaces.add(dir);
    const dockStack = async (side = "left") =>
      firstStack((await dockOf(services))?.sides.find((entry) => entry.side === side)?.root) ??
      null;
    const [d1, d2] = (paneIdsIn(await dockStack()) ?? []) as [string, string];
    const wp = await app.createPane({ surfaceId: workspace.id, type: "workspaces" });
    const wp2 = await app.createPane({ surfaceId: workspace.id, type: "workspaces" });
    const scopeOf = async (paneId: string) => (await services?.layout.getPane(paneId))?.surfaceId;
    return { app, workspace, dockStack, d1, d2, wp, wp2, scopeOf };
  }

  test("a workspace pane dropped on a dock pane becomes a dock tab", async () => {
    const { app, workspace, dockStack, d1, d2, wp, scopeOf } = await ready();
    expect(await app.movePane(wp.id, d2, "tab-before")).toBe(true);
    expect(await scopeOf(wp.id)).toMatch(/^dock:/);
    expect(paneIdsIn(await dockStack())).toEqual([d1, wp.id, d2]);
    const layout = await rootOf(services, workspace.id);
    expect(JSON.stringify(layout)).not.toContain(wp.id);
  });

  test("a workspace pane can be sent to an empty dock side", async () => {
    const { app, dockStack, wp, scopeOf } = await ready();
    expect(await app.movePaneToDock(wp.id, "bottom")).toBe(true);
    expect(await scopeOf(wp.id)).toMatch(/^dock:/);
    expect(paneIdsIn(await dockStack("bottom"))).toEqual([wp.id]);
  });

  test("a dock pane dropped on a workspace pane joins the workspace layout", async () => {
    const { app, workspace, dockStack, d1, d2, wp, scopeOf } = await ready();
    expect(await app.movePane(d1, wp.id, "right")).toBe(true);
    expect(await scopeOf(d1)).toBe(workspace.id);
    expect(paneIdsIn(await dockStack())).toEqual([d2]);
    const layout = await rootOf(services, workspace.id);
    expect(JSON.stringify(layout)).toContain(d1);
  });

  test("a dock pane dropped on an empty workspace becomes its only pane", async () => {
    const { app, workspace, dockStack, d1, d2, wp, scopeOf } = await ready();
    const emptyDir = join(dir, "empty");
    mkdirSync(emptyDir);
    const empty = await services?.workspaces.add(emptyDir);
    const emptyId = empty?.id as string;
    expect(await app.movePaneToWorkspace(d1, emptyId)).toBe(true);
    expect(await scopeOf(d1)).toBe(emptyId);
    expect(paneIdsIn(await dockStack())).toEqual([d2]);
    expect(JSON.stringify(await rootOf(services, emptyId))).toContain(d1);
    expect(await app.movePaneToWorkspace(d2, emptyId)).toBe(false);
    expect(await app.movePaneToWorkspace(d2, workspace.id)).toBe(false);
    expect(await app.movePaneToWorkspace(wp.id, emptyId)).toBe(false);
  });

  test("a whole stack of workspace tabs dropped on a dock pane joins the dock with every tab", async () => {
    const { app, workspace, dockStack, d1, d2, wp, scopeOf } = await ready();
    const tab = await app.addTab(wp.id);
    const moved = [wp.id, tab?.id as string];
    expect(await app.movePane(wp.id, d2, "tab-after", { wholeStack: true })).toBe(true);
    for (const id of moved) expect(await scopeOf(id)).toMatch(/^dock:/);
    expect(paneIdsIn(await dockStack())).toEqual([d1, d2, ...moved]);
    const layout = JSON.stringify(await rootOf(services, workspace.id));
    for (const id of moved) expect(layout).not.toContain(id);
  });

  test("a whole stack can be sent to an empty dock side", async () => {
    const { app, dockStack, wp, scopeOf } = await ready();
    const tab = await app.addTab(wp.id);
    expect(await app.movePaneToDock(wp.id, "bottom", { wholeStack: true })).toBe(true);
    expect(await scopeOf(tab?.id as string)).toMatch(/^dock:/);
    expect(paneIdsIn(await dockStack("bottom"))).toEqual([wp.id, tab?.id as string]);
  });

  test("a pane opened at a drop zone lands there in one transaction", async () => {
    const { app, workspace, dockStack, d1, d2, wp, scopeOf } = await ready();
    const beside = await app.createPane({
      type: "workspaces",
      drop: { targetId: wp.id, zone: "bottom" },
    });
    expect(await scopeOf(beside.id)).toBe(workspace.id);
    const root = await rootOf(services, workspace.id);
    expect(stackWith(root, beside.id)?.tabs.map(tabKey)).toEqual([beside.id]);
    expect(stackWith(root, wp.id)?.tabs.map(tabKey)).not.toContain(beside.id);
    const inDock = await app.createPane({
      type: "workspaces",
      drop: { targetId: d2, zone: "tab-before" },
    });
    expect(await scopeOf(inDock.id)).toMatch(/^dock:/);
    expect(paneIdsIn(await dockStack())).toEqual([d1, inDock.id, d2]);
  });

  test("a pane opened at a zone lands beside a pane inside a group, and around a whole layout", async () => {
    const { app, workspace, wp } = await ready();
    await app.splitPane(wp.id, "vertical", {});
    const inGroup = await app.createPane({
      type: "workspaces",
      drop: { targetId: wp.id, zone: "right" },
    });
    const around = await app.createPane({
      type: "workspaces",
      drop: { targetId: wp.id, zone: "left", surfaceEdge: true },
    });
    const root = await rootOf(services, workspace.id);
    // the first child is the new stack at the edge of the whole layout
    expect(root?.type === "split" && root.children[0]).toEqual(
      expect.objectContaining({ tabs: [{ pane: around.id }] }),
    );
    expect(stackWith(root, inGroup.id)?.tabs.map(tabKey)).toEqual([inGroup.id]);
    expect(layoutTabIdOf(root, inGroup.id)).toBeDefined();
  });

  test("a pane opened at a drop zone names no surface and never floats", async () => {
    const { app, workspace, wp } = await ready();
    const drop = { targetId: wp.id, zone: "left" } as const;
    await expect(
      app.createPane({ type: "workspaces", surfaceId: workspace.id, drop }),
    ).rejects.toThrow(/target's surface/);
    await expect(app.createPane({ type: "workspaces", floating: true, drop })).rejects.toThrow(
      /target's surface/,
    );
    await expect(
      app.createPane({ type: "workspaces", drop: { targetId: "missing", zone: "left" } }),
    ).rejects.toThrow(/does not exist/);
  });

  test("a dock pane can move to another dock side and reorder inside its stack", async () => {
    const { app, dockStack, d1, d2 } = await ready();
    expect(await app.movePaneToDock(d1, "right")).toBe(true);
    expect(paneIdsIn(await dockStack("right"))).toEqual([d1]);
    expect(paneIdsIn(await dockStack())).toEqual([d2]);
    expect(await app.movePane(d1, d2, "tab-after")).toBe(true);
    expect(paneIdsIn(await dockStack())).toEqual([d2, d1]);
    expect(await dockStack("right")).toBeNull();
  });

  test("moving the last dock pane out leaves its side empty", async () => {
    const { app, dockStack, d1, d2, wp } = await ready();
    await app.movePane(d1, wp.id, "right");
    await app.movePane(d2, wp.id, "left");
    expect(await dockStack()).toBeNull();
  });

  test("panes of different workspaces still cannot be moved into each other", async () => {
    const { app, wp } = await ready();
    const otherDir = join(dir, "other");
    mkdirSync(otherDir);
    const other = await services?.workspaces.add(otherDir);
    const foreign = await app.createPane({ surfaceId: other?.id, type: "workspaces" });
    await expect(app.movePane(wp.id, foreign.id, "right")).rejects.toThrow(/across workspaces/);
  });

  test("a tab of a pane opens in that pane's workspace, whichever workspace is active", async () => {
    const { app, wp, scopeOf } = await ready();
    const otherDir = join(dir, "other");
    mkdirSync(otherDir);
    const other = await services?.workspaces.add(otherDir);
    await services?.workspaces.activate(other?.id ?? "");

    const tab = await app.addTab(wp.id, { type: "workspaces" });

    expect(await scopeOf(tab?.id ?? "")).toBe(await scopeOf(wp.id));
  });

  test("a floating pane moves into the dock and its float goes away", async () => {
    const { app, workspace } = await ready();
    const floating = await app.createPane({ type: "workspaces", floating: true });
    expect(floating.surfaceId).not.toBe(workspace.id);
    expect(await app.movePaneToDock(floating.id, "left")).toBe(true);
    expect((await services?.layout.getPane(floating.id))?.surfaceId).toBe("dock:left");
    expect(await services?.surfaces.get(floating.surfaceId)).toBeNull();
  });

  test("unknown panes move nothing", async () => {
    const { app, wp } = await ready();
    expect(await app.movePane("missing", wp.id, "right")).toBe(false);
    expect(await app.movePaneToDock("missing", "left")).toBe(false);
  });
});

/** The layout tab, in a tree, whose layout holds the pane; undefined when none does. */
function layoutTabIdOf(root: LayoutNode | null | undefined, paneId: string): string | undefined {
  for (const stack of stacksOf(root)) {
    for (const tab of stack.tabs) {
      if ("layout" in tab && panesOf(tab.layout).includes(paneId)) return tab.id;
    }
  }
  return undefined;
}

/** The stack that holds a tab with the key (a pane id, or a layout tab id). */
function stackWith(root: LayoutNode | null | undefined, key: string) {
  return stacksOf(root).find((stack) => stack.tabs.some((tab) => tabKey(tab) === key));
}

describe("moving a layout tab", () => {
  const TWO = { dock: [{ side: "left", panes: ["workspaces", "workspaces"] }] };

  // A workspace whose layout holds one layout tab of panes a and b, beside pane c.
  async function withLayoutTab() {
    services = await start(TWO);
    const app = services.application;
    const workspace = await services.workspaces.add(dir);
    const a = await app.createPane({ surfaceId: workspace.id, type: "workspaces" });
    const b = await app.createPane({ surfaceId: workspace.id, type: "workspaces" });
    const c = await app.createPane({ surfaceId: workspace.id, type: "workspaces" });
    expect(await app.movePane(b.id, a.id, "nest")).toBe(true);
    const tabId = layoutTabIdOf(await rootOf(services, workspace.id), a.id) ?? "";
    const scopeOf = async (paneId: string) => (await services?.layout.getPane(paneId))?.surfaceId;
    const layoutOf = async (workspaceId = workspace.id) =>
      JSON.stringify(await rootOf(services, workspaceId));
    return { app, workspace, a, b, c, tabId, scopeOf, layoutOf };
  }

  test("moves within its workspace as one tab", async () => {
    const { app, workspace, a, b, c, tabId } = await withLayoutTab();
    expect(await app.movePane(a.id, c.id, "right", { layoutTabId: tabId })).toBe(true);
    const root = await rootOf(services, workspace.id);
    expect(stackWith(root, tabId)?.tabs.map(tabKey)).toEqual([tabId]);
    expect(stackWith(root, c.id)?.tabs.map(tabKey)).toEqual([c.id]);
    expect(layoutTabIdOf(root, a.id)).toBe(tabId);
    expect(layoutTabIdOf(root, b.id)).toBe(tabId);
  });

  test("moves to a dock side as one tab, and its panes change scope", async () => {
    const { app, workspace, a, b, tabId, scopeOf } = await withLayoutTab();
    expect(await app.movePaneToDock(a.id, "bottom", { layoutTabId: tabId })).toBe(true);
    expect(await scopeOf(a.id)).toMatch(/^dock:/);
    expect(await scopeOf(b.id)).toMatch(/^dock:/);
    const bottom = (await dockOf(services))?.sides.find((side) => side.side === "bottom");
    expect(stackWith(bottom?.root, tabId)?.tabs.map(tabKey)).toEqual([tabId]);
    expect(layoutTabIdOf(bottom?.root, b.id)).toBe(tabId);
    expect(layoutTabIdOf(await rootOf(services, workspace.id), a.id)).toBeUndefined();
  });

  test("with a fixed-size pane is refused and nothing changes", async () => {
    const { app, workspace, c, scopeOf, layoutOf } = await withLayoutTab();
    const bar = await app.createPane({ surfaceId: workspace.id, type: "bar" });
    expect(await app.movePane(bar.id, c.id, "nest")).toBe(true);
    const barTab = layoutTabIdOf(await rootOf(services, workspace.id), bar.id) ?? "";
    expect(barTab).not.toBe("");
    const before = await layoutOf();
    await expect(app.movePaneToDock(c.id, "bottom", { layoutTabId: barTab })).rejects.toThrow(
      /fixed-size/,
    );
    expect(await layoutOf()).toBe(before);
    expect(await scopeOf(c.id)).toBe(workspace.id);
  });

  test("moves to another workspace and its panes change scope", async () => {
    const { app, workspace, a, b, c, tabId, scopeOf, layoutOf } = await withLayoutTab();
    const otherDir = join(dir, "other");
    mkdirSync(otherDir);
    const other = await services?.workspaces.add(otherDir);
    if (!other) throw new Error("the other workspace was not added");
    const otherId = other.id;
    const kept = await app.createPane({ surfaceId: otherId, type: "workspaces" });

    expect(await app.movePaneToWorkspace(a.id, otherId, tabId)).toBe(true);

    expect(await scopeOf(a.id)).toBe(otherId);
    expect(await scopeOf(b.id)).toBe(otherId);
    expect(await scopeOf(c.id)).toBe(workspace.id);
    const moved = await rootOf(services, otherId);
    expect(stackWith(moved, tabId)?.tabs.map(tabKey)).toEqual([tabId]);
    expect(layoutTabIdOf(moved, b.id)).toBe(tabId);
    expect(layoutTabIdOf(moved, kept.id)).toBeUndefined();
    expect(layoutTabIdOf(await rootOf(services, workspace.id), a.id)).toBeUndefined();
    expect(await app.movePaneToWorkspace(a.id, otherId, tabId)).toBe(false);
    expect(await layoutOf(otherId)).toBe(JSON.stringify(moved));
  });

  test("names a pane that is not in it, and then nothing moves", async () => {
    const { app, workspace, a, c, tabId, scopeOf, layoutOf } = await withLayoutTab();
    const before = await layoutOf();
    await expect(app.movePane(c.id, a.id, "right", { layoutTabId: tabId })).rejects.toThrow(
      /is not in layout tab/,
    );
    await expect(app.movePaneToDock(c.id, "bottom", { layoutTabId: tabId })).rejects.toThrow(
      /is not in layout tab/,
    );
    expect(await layoutOf()).toBe(before);
    expect(await scopeOf(c.id)).toBe(workspace.id);
  });

  test("a dock layout tab dropped on a workspace pane joins the workspace as one tab", async () => {
    services = await start(TWO);
    const app = services.application;
    const workspace = await services.workspaces.add(dir);
    const dockLeft = async () =>
      (await dockOf(services))?.sides.find((side) => side.side === "left")?.root;
    const [d1, d2] = paneIdsIn(firstStack(await dockLeft()));
    if (d1 === undefined || d2 === undefined) throw new Error("the dock side holds two panes");
    const c = await app.createPane({ surfaceId: workspace.id, type: "workspaces" });
    expect(await app.movePane(d1, d2, "nest")).toBe(true);
    const tabId = layoutTabIdOf(await dockLeft(), d1) ?? "";

    expect(await app.movePane(d1, c.id, "right", { layoutTabId: tabId })).toBe(true);

    expect(await services?.layout.getPane(d1)).toMatchObject({ surfaceId: workspace.id });
    expect(await services?.layout.getPane(d2)).toMatchObject({ surfaceId: workspace.id });
    expect(layoutTabIdOf(await dockLeft(), d1)).toBeUndefined();
    const root = await rootOf(services, workspace.id);
    expect(stackWith(root, tabId)?.tabs.map(tabKey)).toEqual([tabId]);
    expect(layoutTabIdOf(root, d2)).toBe(tabId);
  });
});

describe("the bar in the dock", () => {
  async function withBar() {
    services = await start({});
    const app = services.application;
    const [bar] = await dockPanes(services);
    return { app, barId: bar?.id as string };
  }

  test("cannot be closed", async () => {
    const { app, barId } = await withBar();
    await expect(app.closePane(barId)).rejects.toThrow(/bar pane cannot be closed/);
    expect(await services?.layout.getPane(barId)).not.toBeNull();
  });

  test("comes back as a fresh bar when the dock is reset", async () => {
    const { app, barId } = await withBar();
    await app.resetDock();
    const panes = (await dockPanes(services)) ?? [];
    expect(panes.map((pane) => pane.type)).toEqual(["bar"]);
    expect(panes[0]?.id).not.toBe(barId);
  });
});

describe("closing a pane names the tab that takes its place", () => {
  async function ready() {
    services = await start({ dock: [{ side: "left", panes: ["workspaces", "workspaces"] }] });
    const app = services.application;
    const workspace = await services.workspaces.add(dir);
    const create = () => app.createPane({ surfaceId: workspace.id, type: "workspaces" });
    const [a, b, c] = [await create(), await create(), await create()];
    await app.movePane(b.id, a.id, "tab-after");
    await app.movePane(c.id, b.id, "tab-after");
    await app.activatePane(c.id);
    const stack = async () => firstStack(await rootOf(services, workspace.id));
    const dockStack = async () =>
      firstStack((await dockOf(services))?.sides.find((entry) => entry.side === "left")?.root);
    return { app, a, b, c, stack, dockStack };
  }

  test("without a name the stack shows its first tab", async () => {
    const { app, a, c, stack } = await ready();
    expect(await app.closePane(c.id)).toBe(true);
    expect((await stack())?.active).toBe(a.id);
  });

  test("the named tab is active in the change that removes the pane", async () => {
    const { app, a, b, c, stack } = await ready();
    expect(await app.closePane(c.id, { activate: b.id })).toBe(true);
    expect(paneIdsIn(await stack())).toEqual([a.id, b.id]);
    expect((await stack())?.active).toBe(b.id);
  });

  test("a name that is not a pane closes the pane alone", async () => {
    const { app, a, c, stack } = await ready();
    expect(await app.closePane(c.id, { activate: "missing" })).toBe(true);
    expect((await stack())?.active).toBe(a.id);
  });

  test("a dock pane's close names a dock tab", async () => {
    const { app, dockStack } = await ready();
    const [d1, d2] = paneIdsIn(await dockStack()) as [string, string];
    const added = await app.addTab(d1);
    await app.activatePane(added?.id as string);
    expect(await app.closePane(added?.id as string, { activate: d2 })).toBe(true);
    expect(paneIdsIn(await dockStack())).toEqual([d1, d2]);
    expect((await dockStack())?.active).toBe(d2);
  });

  test("a workspace pane's close can name a dock tab", async () => {
    const { app, c, dockStack } = await ready();
    const [d1, d2] = paneIdsIn(await dockStack()) as [string, string];
    expect((await dockStack())?.active).toBe(d1);
    expect(await app.closePane(c.id, { activate: d2 })).toBe(true);
    expect((await dockStack())?.active).toBe(d2);
    expect(await services?.layout.getPane(c.id)).toBeNull();
  });
});

describe("floating windows in the composed server", () => {
  async function withWorkspace() {
    services = await start({ dock: [] });
    const workspace = await services.workspaces.add(dir);
    return { app: services.application, workspace };
  }

  test("a floating pane opens in a float of its own and names no surface", async () => {
    const { app, workspace } = await withWorkspace();
    const pane = await app.createPane({ type: "workspaces", floating: true });
    expect(pane.surfaceId).toStartWith("f_");
    expect(await services?.surfaces.kind(pane.surfaceId)).toBe("float");
    expect(await rootOf(services, workspace.id)).toBeNull();
    await expect(
      app.createPane({ surfaceId: workspace.id, type: "workspaces", floating: true }),
    ).rejects.toThrow(/names no surface/);
    const snapshot = await buildSnapshot(services as PaneAdeServices);
    expect(snapshot.surfaces[pane.surfaceId]?.kind).toBe("float");
    expect(snapshot.panes.find((entry) => entry.id === pane.id)?.surfaceId).toBe(pane.surfaceId);
  });

  test("closing the last pane of a float removes the float", async () => {
    const { app } = await withWorkspace();
    const pane = await app.createPane({ type: "workspaces", floating: true });
    expect(await app.closePane(pane.id)).toBe(true);
    expect(await services?.surfaces.get(pane.surfaceId)).toBeNull();
  });

  test("a pane moves to a new float, back into a workspace, and the float goes away", async () => {
    const { app, workspace } = await withWorkspace();
    const kept = await app.createPane({ surfaceId: workspace.id, type: "workspaces" });
    const moved = await app.createPane({ surfaceId: workspace.id, type: "workspaces" });
    expect(await app.movePaneToFloat(moved.id)).toBe(true);
    const floatId = (await services?.layout.getPane(moved.id))?.surfaceId as string;
    expect(floatId).toStartWith("f_");
    expect(panesOf(await rootOf(services, workspace.id))).toEqual([kept.id]);
    expect(await app.movePaneToFloat(moved.id)).toBe(false);
    expect(await app.movePaneToWorkspace(moved.id, workspace.id)).toBe(true);
    expect(await services?.surfaces.get(floatId)).toBeNull();
    expect(panesOf(await rootOf(services, workspace.id)).sort()).toEqual(
      [kept.id, moved.id].sort(),
    );
  });

  test("setFloatGeometry returns the clamped window and raiseFloat orders the windows", async () => {
    const { app } = await withWorkspace();
    const first = await app.createPane({ type: "workspaces", floating: true });
    const second = await app.createPane({ type: "workspaces", floating: true });
    const placed = await app.setFloatGeometry(first.surfaceId, {
      dx: 5,
      dy: 5,
      width: 1,
      height: 1e9,
    });
    expect(placed).toMatchObject({ dx: 5, dy: 5, width: 240, height: 4000 });
    expect(await services?.surfaces.get(first.surfaceId)).toEqual(placed);
    const raised = await app.raiseFloat(first.surfaceId);
    const other = await services?.surfaces.get(second.surfaceId);
    expect(raised.z).toBeGreaterThan((other as { z: number }).z);
    expect((await app.raiseFloat(first.surfaceId)).z).toBe(raised.z);
  });

  test("a float pane starts in the workspace that is active, like a dock pane", async () => {
    const { app, workspace } = await withWorkspace();
    const seen: string[] = [];
    (services?.paneRuntimes as Record<string, unknown>).workspaces = {
      type: "workspaces",
      start: async (pane: { surfaceId: string }) => {
        seen.push(pane.surfaceId);
        return undefined;
      },
    };
    const pane = await app.createPane({ type: "workspaces", floating: true });
    await app.startPane(pane.id, {} as never);
    expect(seen).toEqual([workspace.id]);
  });

  test("a float pane can be shown in a workspace's mobile view", async () => {
    const { app, workspace } = await withWorkspace();
    const pane = await app.createPane({ type: "workspaces", floating: true });
    await services?.layout.applyMobileAction(workspace.id, { kind: "show", paneId: pane.id });
    expect((await services?.layout.getMobileView(workspace.id))?.history).toEqual([pane.id]);
  });

  test("a float that cannot be read stays out of the snapshot and closeAllFloats deletes it", async () => {
    const { app } = await withWorkspace();
    const good = await app.createPane({ type: "workspaces", floating: true });
    const bad = await app.createPane({ type: "doctor", floating: true });
    await services?.db
      .updateTable("surfaces")
      .set({ dx: null })
      .where("id", "=", bad.surfaceId)
      .execute();
    const snapshot = await buildSnapshot(services as PaneAdeServices);
    expect(Object.keys(snapshot.surfaces)).toContain(good.surfaceId);
    expect(Object.keys(snapshot.surfaces)).not.toContain(bad.surfaceId);
    expect(snapshot.panes.map((pane) => pane.id)).not.toContain(bad.id);
    expect(await readSurface((services as PaneAdeServices).surfaces, bad.surfaceId)).toBeNull();

    expect(await app.closeAllFloats()).toBe(1);
    expect(await services?.surfaces.read(bad.surfaceId)).toBeNull();
    expect(await services?.layout.getPane(bad.id)).toBeNull();
    expect(await services?.layout.getPane(good.id)).toBeNull();
  });

  test("a float whose rows make no tree is hidden the same way", async () => {
    const { app } = await withWorkspace();
    const bad = await app.createPane({ type: "workspaces", floating: true });
    await corruptSurface(services as PaneAdeServices, bad.surfaceId);
    const snapshot = await buildSnapshot(services as PaneAdeServices);
    expect(Object.keys(snapshot.surfaces)).not.toContain(bad.surfaceId);
    expect(await app.closeAllFloats()).toBe(0);
    expect(await services?.surfaces.read(bad.surfaceId)).toBeNull();
  });

  test("a fit pane named onto a float by surface id is refused", async () => {
    const { app } = await withWorkspace();
    const base = await app.createPane({ type: "workspaces", floating: true });
    await expect(
      app.createPane({ surfaceId: base.surfaceId, type: "bar", floating: false }),
    ).rejects.toThrow(/stays in the dock/);
  });

  test("resetting a float that cannot be read removes it with its panes", async () => {
    const { app } = await withWorkspace();
    const pane = await app.createPane({ type: "workspaces", floating: true });
    await corruptSurface(services as PaneAdeServices, pane.surfaceId);
    await app.resetSurface(pane.surfaceId);
    expect(await services?.surfaces.get(pane.surfaceId)).toBeNull();
    expect(await services?.layout.getPane(pane.id)).toBeNull();
  });
});
