import { describe, expect, test } from "bun:test";
import {
  type DockConfig,
  emptyPaneDefinition,
  type LayoutNode,
  PaneAdeError,
  type PaneRegistry,
  stackOf,
  stacksOf,
} from "@pane-ade/core";
import { openDatabase, type PaneAdeDatabase } from "@pane-ade/db";
import { sql } from "kysely";
import {
  corruptStoredTree,
  createTestServices,
  createTestTables,
  paneIdsIn,
  setStoredRoot,
} from "./test-support.ts";

/** The first stack of a dock side's tree; these tests keep one stack per side. */
const firstStack = (node: LayoutNode | null | undefined) => stacksOf(node)[0] ?? null;

const registry: PaneRegistry = {
  alpha: emptyPaneDefinition("alpha"),
  beta: emptyPaneDefinition("beta"),
};

const config: DockConfig = [{ side: "left", panes: [{ type: "alpha" }] }];

async function setup() {
  const db = openDatabase(":memory:");
  await createTestTables(db);
  return { db, ...createTestServices(db, registry) };
}

/**
 * Make every insert and update of a surface, and every insert of one of its rows, fail, so a write
 * can die midway. `scope` is one surface's id or `dock` for its sides; no scope hits every surface.
 */
async function failSurfaceWrites(db: PaneAdeDatabase, scope?: string): Promise<void> {
  const surface = scope === "dock" ? "NEW.kind = 'dock'" : `NEW.id = '${scope}'`;
  const node = scope === "dock" ? "NEW.surface_id LIKE 'dock:%'" : `NEW.surface_id = '${scope}'`;
  const [onSurface, onNode] = scope === undefined ? ["1 = 1", "1 = 1"] : [surface, node];
  for (const [name, event, table, when] of [
    ["fail_surface_insert", "INSERT", "surfaces", onSurface],
    ["fail_surface_update", "UPDATE", "surfaces", onSurface],
    ["fail_node_insert", "INSERT", "surface_nodes", onNode],
  ]) {
    await sql
      .raw(
        `CREATE TRIGGER ${name} BEFORE ${event} ON ${table} WHEN ${when} BEGIN SELECT RAISE(ABORT, 'injected'); END;`,
      )
      .execute(db);
  }
}

/** One surface's rows as stored; undefined when it has none. */
async function rawRoot(db: PaneAdeDatabase, surfaceId: string): Promise<string | undefined> {
  const rows = await db
    .selectFrom("surface_nodes")
    .selectAll()
    .where("surface_id", "=", surfaceId)
    .orderBy("id")
    .execute();
  return rows.length === 0 ? undefined : JSON.stringify(rows);
}

async function rawDock(db: PaneAdeDatabase): Promise<string> {
  const rows = await db
    .selectFrom("surfaces")
    .selectAll()
    .where("kind", "=", "dock")
    .orderBy("id")
    .execute();
  const nodes = await db
    .selectFrom("surface_nodes")
    .selectAll()
    .where("surface_id", "like", "dock:%")
    .orderBy("id")
    .execute();
  return JSON.stringify({ rows, nodes });
}

function treePaneIds(node: LayoutNode | null): string[] {
  if (!node) return [];
  if (node.type === "stack") return paneIdsIn(node);
  return node.children.flatMap((child) => treePaneIds(child));
}

async function paneRows(db: PaneAdeDatabase): Promise<string[]> {
  const rows = await db.selectFrom("panes").select("id").orderBy("id").execute();
  return rows.map((row) => row.id);
}

describe("surface writes are atomic", () => {
  test("a failed create leaves no pane row, no surface and no notification", async () => {
    const { db, layout, surfaces } = await setup();
    try {
      await failSurfaceWrites(db);
      const heard: string[] = [];
      surfaces.onChange((surfaceId) => heard.push(surfaceId));
      await expect(layout.createPane({ surfaceId: "w_1", type: "alpha" })).rejects.toThrow(
        "injected",
      );
      expect(await paneRows(db)).toEqual([]);
      expect(await rawRoot(db, "w_1")).toBeUndefined();
      expect(heard).toEqual([]);
    } finally {
      await db.destroy();
    }
  });

  test("a failed split leaves the source pane alone and the tree byte-identical", async () => {
    const { db, layout, splitPane } = await setup();
    try {
      const source = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const before = await rawRoot(db, "w_1");
      await failSurfaceWrites(db);
      await expect(splitPane(source.id, "horizontal")).rejects.toThrow("injected");
      expect(await paneRows(db)).toEqual([source.id]);
      expect(await rawRoot(db, "w_1")).toBe(before);
    } finally {
      await db.destroy();
    }
  });

  test("a failed add-tab leaves no pane row", async () => {
    const { db, layout, addTab } = await setup();
    try {
      const anchor = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await failSurfaceWrites(db);
      await expect(addTab(anchor.id)).rejects.toThrow("injected");
      expect(await paneRows(db)).toEqual([anchor.id]);
    } finally {
      await db.destroy();
    }
  });

  test("a failed remove keeps the pane and the tree", async () => {
    const { db, layout, removePane } = await setup();
    try {
      const first = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const second = await layout.createPane({ surfaceId: "w_1", type: "beta" });
      const before = await rawRoot(db, "w_1");
      await failSurfaceWrites(db);
      await expect(removePane(first.id)).rejects.toThrow("injected");
      expect(await paneRows(db)).toEqual([first.id, second.id].sort());
      expect(await rawRoot(db, "w_1")).toBe(before);
    } finally {
      await db.destroy();
    }
  });

  test("a failed dock write rolls back a workspace to dock move, row and trees", async () => {
    const { db, layout, dock, movePane } = await setup();
    try {
      await dock.seed(config);
      const pane = await layout.createPane({ surfaceId: "w_1", type: "beta" });
      const other = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const before = await rawRoot(db, "w_1");
      await failSurfaceWrites(db, "dock:left");
      await expect(movePane(pane.id, { surfaceId: "dock:left" })).rejects.toThrow("injected");
      expect((await layout.getPane(pane.id))?.surfaceId).toBe("w_1");
      expect(await rawRoot(db, "w_1")).toBe(before);
      expect(other.surfaceId).toBe("w_1");
    } finally {
      await db.destroy();
    }
  });

  test("a failed workspace write rolls back a dock to workspace move, row and trees", async () => {
    const { db, layout, dock, movePane } = await setup();
    try {
      await dock.seed(config);
      const target = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const dockPane = paneIdsIn(
        firstStack((await dock.get()).sides.find((side) => side.root)?.root),
      )[0];
      if (!dockPane) throw new Error("the seed did not place a pane");
      const dockBefore = await rawDock(db);
      await failSurfaceWrites(db, "w_1");
      await expect(movePane(dockPane, { targetId: target.id, zone: "right" })).rejects.toThrow(
        "injected",
      );
      expect((await layout.getPane(dockPane))?.surfaceId).toBe("dock:left");
      expect(await rawDock(db)).toBe(dockBefore);
    } finally {
      await db.destroy();
    }
  });

  test("a failed dock add-tab leaves no new pane row", async () => {
    const { db, layout, dock, addTab } = await setup();
    try {
      await dock.seed(config);
      const anchor = paneIdsIn(
        firstStack((await dock.get()).sides.find((side) => side.root)?.root),
      )[0];
      if (!anchor) throw new Error("the seed did not place a pane");
      const before = await paneRows(db);
      await failSurfaceWrites(db, "dock");
      await expect(addTab(anchor)).rejects.toThrow("injected");
      expect(await paneRows(db)).toEqual(before);
      expect(await layout.getPane(anchor)).not.toBeNull();
    } finally {
      await db.destroy();
    }
  });

  test("a failed dock reset leaves the old sides and panes intact", async () => {
    const { db, dock } = await setup();
    try {
      await dock.seed(config);
      const beforeRecord = await rawDock(db);
      const beforePanes = await paneRows(db);
      await sql
        .raw(
          "CREATE TRIGGER fail_dock_seed BEFORE INSERT ON surfaces WHEN NEW.kind = 'dock' BEGIN SELECT RAISE(ABORT, 'injected'); END;",
        )
        .execute(db);
      await expect(dock.reset(config, async () => {})).rejects.toThrow("injected");
      expect(await rawDock(db)).toBe(beforeRecord);
      expect(await paneRows(db)).toEqual(beforePanes);
    } finally {
      await db.destroy();
    }
  });
});

describe("corrupt stored state", () => {
  test("an unreadable tree throws, is not overwritten, and blocks writes", async () => {
    const { db, layout, surfaces, resetLayout } = await setup();
    try {
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const stranded = async () => {
        await setStoredRoot(db, "w_1", stackOf(pane.id));
        await db
          .updateTable("surface_nodes")
          .set({ active_id: "ghost" })
          .where("kind", "=", "stack")
          .execute();
      };
      for (const corrupt of [() => corruptStoredTree(db, "w_1"), stranded]) {
        await corrupt();
        const stored = await rawRoot(db, "w_1");
        await expect(surfaces.get("w_1")).rejects.toThrow(PaneAdeError);
        await expect(surfaces.get("w_1")).rejects.toThrow(/surface w_1 is unreadable/);
        await expect(layout.createPane({ surfaceId: "w_1", type: "beta" })).rejects.toThrow(
          /unreadable/,
        );
        expect(await paneRows(db)).toEqual([pane.id]);
        expect(await rawRoot(db, "w_1")).toBe(stored);
      }
      await resetLayout("w_1");
      expect((await surfaces.get("w_1"))?.root).toEqual({
        type: "stack",
        tabs: [{ pane: pane.id }],
        active: pane.id,
      });
      const created = await layout.createPane({ surfaceId: "w_1", type: "beta" });
      expect(JSON.stringify((await surfaces.get("w_1"))?.root)).toContain(created.id);
      expect(await layout.getPane(created.id)).not.toBeNull();
    } finally {
      await db.destroy();
    }
  });

  test("an unreadable surface is reported beside its surface, with no tree", async () => {
    const { db, layout, surfaces } = await setup();
    try {
      await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await corruptStoredTree(db, "w_1");
      const read = await surfaces.read("w_1");
      expect(read?.surface).toEqual({ id: "w_1", kind: "workspace", root: null });
      expect(read?.error).toMatch(/unreadable/);
    } finally {
      await db.destroy();
    }
  });

  test("an unreadable dock side is not rewritten by a repair", async () => {
    const { db, dock, surfaces } = await setup();
    try {
      await dock.seed(config);
      await corruptStoredTree(db, "dock:left");
      const corrupt = await rawRoot(db, "dock:left");
      await expect(surfaces.get("dock:left")).rejects.toThrow(/unreadable/);
      await dock.get();
      expect(await rawRoot(db, "dock:left")).toBe(corrupt);
    } finally {
      await db.destroy();
    }
  });

  test("a corrupt tree is not hidden by a failed create", async () => {
    const { db, layout } = await setup();
    try {
      await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await corruptStoredTree(db, "w_1");
      const corrupt = await rawRoot(db, "w_1");
      await expect(layout.createPane({ surfaceId: "w_1", type: "beta" })).rejects.toThrow(
        PaneAdeError,
      );
      expect(await rawRoot(db, "w_1")).toBe(corrupt);
    } finally {
      await db.destroy();
    }
  });
});

describe("concurrent operations", () => {
  test("two creates on one workspace both land with unique sorts", async () => {
    const { db, layout, getLayout } = await setup();
    try {
      const [first, second] = await Promise.all([
        layout.createPane({ surfaceId: "w_1", type: "alpha" }),
        layout.createPane({ surfaceId: "w_1", type: "beta" }),
      ]);
      const panes = await layout.listPanes("w_1");
      expect(panes.map((pane) => pane.id).sort()).toEqual([first.id, second.id].sort());
      expect(new Set(panes.map((pane) => pane.sort)).size).toBe(2);
      const root = await getLayout("w_1");
      const held = root?.type === "split" ? root.children : root ? [root] : [];
      expect(JSON.stringify(held)).toContain(first.id);
      expect(JSON.stringify(held)).toContain(second.id);
    } finally {
      await db.destroy();
    }
  });

  test("a close racing a move never leaves a tree that references a missing pane", async () => {
    const { db, layout, movePane, getLayout, removePane } = await setup();
    try {
      const first = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const second = await layout.createPane({ surfaceId: "w_1", type: "beta" });
      const [, moved] = await Promise.all([
        removePane(first.id),
        movePane(first.id, { targetId: second.id, zone: "left" }),
      ]);
      expect(typeof moved).toBe("boolean");
      const live = new Set((await layout.listPanes("w_1")).map((pane) => pane.id));
      expect(live.has(second.id)).toBe(true);
      for (const id of treePaneIds(await getLayout("w_1"))) {
        expect(live.has(id)).toBe(true);
      }
    } finally {
      await db.destroy();
    }
  });

  test("a move outside its surfaces' locks throws instead of writing", async () => {
    const { db, operations, layout, dock, surfaces } = await setup();
    try {
      await dock.seed(config);
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await expect(
        operations.run(["dock:left"], (op) =>
          op.transaction((trx) =>
            surfaces.movePaneIn(op, trx, pane.id, { surfaceId: "dock:left" }),
          ),
        ),
      ).rejects.toThrow(/does not hold scope/);
      expect((await layout.getPane(pane.id))?.surfaceId).toBe("w_1");
    } finally {
      await db.destroy();
    }
  });

  test("two dock moves serialize and both panes appear once", async () => {
    const { db, dock, dockPanes, movePane } = await setup();
    try {
      await dock.seed([{ side: "left", panes: [{ type: "alpha" }, { type: "beta" }] }]);
      const paneIds = paneIdsIn(firstStack((await dock.get()).sides[0]?.root));
      const [first, second] = paneIds;
      if (!first || !second) throw new Error("the seed did not place two panes");
      await Promise.all([
        movePane(first, { surfaceId: "dock:bottom" }),
        movePane(second, { surfaceId: "dock:bottom" }),
      ]);
      const bottom = (await dock.get()).sides.find((side) => side.side === "bottom");
      expect(paneIdsIn(firstStack(bottom?.root)).sort()).toEqual([first, second].sort());
      const all = (await dock.get()).sides.flatMap((side) => paneIdsIn(firstStack(side.root)));
      expect(all.sort()).toEqual([first, second].sort());
      expect(await dockPanes()).toHaveLength(2);
    } finally {
      await db.destroy();
    }
  });
});
