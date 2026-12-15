import { describe, expect, test } from "bun:test";
import {
  emptyPaneDefinition,
  type LayoutNode,
  type PaneRegistry,
  type StackNode,
  stacksOf,
} from "@pane-ade/core";
import { openDatabase, type PaneAdeDatabase } from "@pane-ade/db";
import {
  createTestServices,
  createTestTables,
  dockSides,
  insertPaneRow,
  paneIdsIn,
  rootOf,
  setStoredRoot,
} from "./test-support.ts";

const registry: PaneRegistry = {
  alpha: emptyPaneDefinition("alpha"),
  beta: emptyPaneDefinition("beta"),
  fixed: emptyPaneDefinition("fixed", { traits: { fixedSize: "fit" } }),
};

async function setup() {
  const db = openDatabase(":memory:");
  await createTestTables(db);
  return { db, ...createTestServices(db, registry) };
}

const stackOf = (...paneIds: string[]): StackNode => ({
  type: "stack",
  tabs: paneIds.map((pane) => ({ pane })),
  active: paneIds[0] as string,
});

const firstStack = (node: LayoutNode | null | undefined) => stacksOf(node)[0] ?? null;

/** What each surface's stored tree holds, read straight from the table: no repair can hide a gap. */
async function storedPlacement(db: PaneAdeDatabase) {
  const surfaces = await db.selectFrom("surfaces").select("id").execute();
  const panes = await db.selectFrom("panes").select(["id", "surface_id"]).execute();
  const tabs = await db
    .selectFrom("surface_nodes")
    .select(["surface_id", "pane_id"])
    .where("kind", "=", "pane-tab")
    .execute();
  return surfaces.map((surface) => ({
    id: surface.id,
    inTree: tabs
      .filter((tab) => tab.surface_id === surface.id)
      .map((tab) => tab.pane_id)
      .sort(),
    owned: panes
      .filter((pane) => pane.surface_id === surface.id)
      .map((pane) => pane.id)
      .sort(),
  }));
}

async function expectAgreement(db: PaneAdeDatabase): Promise<void> {
  for (const surface of await storedPlacement(db)) {
    expect({ surface: surface.id, panes: surface.inTree }).toEqual({
      surface: surface.id,
      panes: surface.owned,
    });
  }
}

describe("moving a pane between surfaces", () => {
  test("a pane moved to a workspace becomes a stack of its own and its row follows", async () => {
    const { db, layout, movePane, getLayout } = await setup();
    try {
      const target = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const moved = await layout.createPane({ surfaceId: "w_2", type: "beta" });
      expect(await movePane(moved.id, { surfaceId: "w_1" })).toBe(true);
      expect((await layout.getPane(moved.id))?.surfaceId).toBe("w_1");
      expect(await getLayout("w_1")).toEqual({
        type: "split",
        dir: "horizontal",
        children: [stackOf(target.id), stackOf(moved.id)],
      });
      expect(await getLayout("w_2")).toBeNull();
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });

  test("a pane dropped beside another workspace's pane is refused", async () => {
    const { db, layout, movePane } = await setup();
    try {
      const target = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const other = await layout.createPane({ surfaceId: "w_2", type: "beta" });
      await expect(movePane(other.id, { targetId: target.id, zone: "right" })).rejects.toThrow(
        /across workspaces/,
      );
      expect((await layout.getPane(other.id))?.surfaceId).toBe("w_2");
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });

  test("a tab zone joins the target's stack on the target's surface", async () => {
    const { db, dock, layout, movePane, surfaces } = await setup();
    try {
      await dock.seed([{ side: "left", panes: [{ type: "alpha" }] }]);
      const target = paneIdsIn(firstStack(await rootOf(surfaces, "dock:left")))[0] as string;
      const moved = await layout.createPane({ surfaceId: "w_1", type: "beta" });
      expect(await movePane(moved.id, { targetId: target, zone: "tab-before" })).toBe(true);
      expect((await layout.getPane(moved.id))?.surfaceId).toBe("dock:left");
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });

  test("a pane placed on an empty dock side gives that side a stack with it", async () => {
    const { db, dock, layout, movePane, surfaces } = await setup();
    try {
      await dock.seed([{ side: "left", panes: [{ type: "alpha" }] }]);
      const moved = await layout.createPane({ surfaceId: "w_1", type: "beta" });
      expect(await movePane(moved.id, { surfaceId: "dock:bottom" })).toBe(true);
      expect(firstStack(await rootOf(surfaces, "dock:bottom"))).toEqual(stackOf(moved.id));
      expect(await rootOf(surfaces, "w_1")).toBeNull();
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });

  test("a pane placed on an occupied dock side is the active tab of its first stack", async () => {
    const { db, dock, layout, movePane, surfaces } = await setup();
    try {
      await dock.seed([{ side: "left", panes: [{ type: "alpha" }] }]);
      const first = paneIdsIn(firstStack(await rootOf(surfaces, "dock:left")))[0] as string;
      const moved = await layout.createPane({ surfaceId: "w_1", type: "beta" });
      await movePane(moved.id, { surfaceId: "dock:left" });
      expect(await rootOf(surfaces, "dock:left")).toEqual({
        type: "stack",
        tabs: [{ pane: first }, { pane: moved.id }],
        active: moved.id,
      });
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });

  test("a pane dropped on a folded dock side opens it", async () => {
    const { db, dock, layout, movePane } = await setup();
    try {
      await dock.seed([{ side: "left", panes: [{ type: "alpha" }] }]);
      await dock.setCollapsed("left", true);
      const moved = await layout.createPane({ surfaceId: "w_1", type: "beta" });
      await movePane(moved.id, { surfaceId: "dock:left" });
      expect(
        (await dock.get()).sides.find((side) => side.side === "left")?.collapsed,
      ).toBeUndefined();
    } finally {
      await db.destroy();
    }
  });

  test("a move to an unknown surface or target changes nothing", async () => {
    const { db, layout, movePane } = await setup();
    try {
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await expect(movePane(pane.id, { surfaceId: "nowhere" })).rejects.toThrow(
        /unknown surface: nowhere/,
      );
      expect(await movePane(pane.id, { targetId: "missing", zone: "left" })).toBe(false);
      expect(await movePane("missing", { surfaceId: "w_2" })).toBe(false);
      expect((await layout.getPane(pane.id))?.surfaceId).toBe("w_1");
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });

  test("a move beside a pane whose tab its surface no longer holds is refused and writes nothing", async () => {
    const { db, dock, layout, movePane, surfaces } = await setup();
    try {
      await dock.seed([{ side: "left", panes: [{ type: "alpha" }, { type: "alpha" }] }]);
      const [kept, orphan] = (await dock.panes()).map((pane) => pane.id) as [string, string];
      await setStoredRoot(db, "dock:left", stackOf(kept));
      const moved = await layout.createPane({ surfaceId: "w_1", type: "beta" });
      const before = await storedPlacement(db);
      await expect(movePane(moved.id, { targetId: orphan, zone: "right" })).rejects.toThrow(
        /no tab/,
      );
      await expect(
        movePane(moved.id, { targetId: kept, zone: "center" }, { targetTabId: "missing" }),
      ).rejects.toThrow(/no tab/);
      expect((await layout.getPane(moved.id))?.surfaceId).toBe("w_1");
      expect(await storedPlacement(db)).toEqual(before);
      expect(await rootOf(surfaces, "dock:left")).toEqual(stackOf(kept));
    } finally {
      await db.destroy();
    }
  });

  test("a move that cannot land creates no row for its destination workspace", async () => {
    const { db, movePane } = await setup();
    try {
      await insertPaneRow(db, { id: "p_lost", surfaceId: "w_1", type: "alpha" });
      expect(await movePane("p_lost", { surfaceId: "w_2" })).toBe(false);
      const ids = (await db.selectFrom("surfaces").select("id").execute()).map((row) => row.id);
      expect(ids).toEqual(["w_1"]);
    } finally {
      await db.destroy();
    }
  });

  test("a fixed-size pane stays in the dock, and its layout tab cannot move", async () => {
    const { db, dock, layout, movePane } = await setup();
    try {
      await dock.seed([{ side: "top", panes: [{ type: "fixed" }] }]);
      const [fit] = (await dock.panes()).map((pane) => pane.id);
      if (fit === undefined) throw new Error("the seed placed no pane");
      await expect(movePane(fit, { surfaceId: "w_1" })).rejects.toThrow(/stays in the dock/);
      expect((await layout.getPane(fit))?.surfaceId).toBe("dock:top");
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });

  test("a move leaves every surface's stored tree and every pane row in agreement", async () => {
    const { db, dock, layout, movePane } = await setup();
    try {
      await dock.seed([
        { side: "left", panes: [{ type: "alpha" }, { type: "beta" }] },
        { side: "top", panes: [{ type: "alpha" }] },
      ]);
      const a = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const b = await layout.createPane({ surfaceId: "w_1", type: "beta" });
      const [left1] = (await dock.panes()).filter((pane) => pane.surfaceId === "dock:left");
      if (!left1) throw new Error("the seed placed no pane");
      await movePane(a.id, { surfaceId: "dock:right" });
      await movePane(left1.id, { targetId: b.id, zone: "bottom" });
      await movePane(b.id, { surfaceId: "w_2" });
      await movePane(a.id, { surfaceId: "dock:top" });
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });
});

describe("closing a pane", () => {
  test("a closed dock pane leaves its side's stored tree at once, with no repair", async () => {
    const { db, dock, removePane } = await setup();
    try {
      await dock.seed([{ side: "left", panes: [{ type: "alpha" }, { type: "beta" }] }]);
      const [first, second] = (await dock.panes()).map((pane) => pane.id) as [string, string];
      await removePane(first);
      const stored = await db
        .selectFrom("surface_nodes")
        .select("pane_id")
        .where("surface_id", "=", "dock:left")
        .where("kind", "=", "pane-tab")
        .execute();
      expect(stored.map((tab) => tab.pane_id)).toEqual([second]);
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });

  test("closing the last pane of a workspace empties its tree and keeps its surface", async () => {
    const { db, layout, surfaces, removePane } = await setup();
    try {
      const only = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await removePane(only.id);
      expect(await surfaces.get("w_1")).toEqual({ id: "w_1", kind: "workspace", root: null });
    } finally {
      await db.destroy();
    }
  });
});

describe("a tree names only the panes of its own surface", () => {
  test("writing another surface's pane into a tree is refused and moves nothing", async () => {
    const { db, layout, setRoot } = await setup();
    try {
      await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const stray = await layout.createPane({ surfaceId: "w_2", type: "beta" });
      await expect(setRoot("w_1", stackOf(stray.id))).rejects.toThrow(/unknown pane/);
      expect((await layout.getPane(stray.id))?.surfaceId).toBe("w_2");
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });

  test("a pane of another surface is not made a tab by a split or an added tab", async () => {
    const { db, layout, splitPane, addTab } = await setup();
    try {
      const a = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const split = await splitPane(a.id, "horizontal");
      const tab = await addTab(a.id);
      expect([split?.surfaceId, tab?.surfaceId]).toEqual(["w_1", "w_1"]);
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });
});

describe("writes need the lock of their surface", () => {
  test("an operation holding another surface's lock cannot edit, replace or drop a tab", async () => {
    const { db, layout, surfaces, operations } = await setup();
    try {
      const a = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const b = await layout.createPane({ surfaceId: "w_1", type: "beta" });
      const before = await storedPlacement(db);
      const held = /does not hold scope "w_1"/;
      const underW2 = <T>(task: Parameters<typeof operations.run<T>>[1]) =>
        operations.run(["w_2"], task);
      await expect(
        underW2((op) => op.transaction((trx) => surfaces.activateIn(op, trx, a.id))),
      ).rejects.toThrow(held);
      await expect(
        underW2((op) => op.transaction((trx) => surfaces.splitIn(op, trx, a.id, "horizontal"))),
      ).rejects.toThrow(held);
      await expect(
        underW2((op) => op.transaction((trx) => surfaces.setRootIn(op, trx, "w_1", null))),
      ).rejects.toThrow(held);
      await expect(
        underW2((op) => op.transaction((trx) => layout.removePaneIn(op, trx, b.id))),
      ).rejects.toThrow(held);
      expect(await storedPlacement(db)).toEqual(before);
    } finally {
      await db.destroy();
    }
  });
});

describe("removing a surface", () => {
  test("removing a workspace's surface deletes its panes and no one else's", async () => {
    const { db, layout, surfaces, operations } = await setup();
    try {
      const heard: string[] = [];
      surfaces.onChange((surfaceId) => heard.push(surfaceId));
      await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await layout.createPane({ surfaceId: "w_1", type: "beta" });
      const kept = await layout.createPane({ surfaceId: "w_2", type: "alpha" });
      heard.length = 0;
      await operations.run(["w_1"], (op) =>
        op.transaction((trx) => surfaces.removeIn(op, trx, "w_1")),
      );
      expect(await layout.listPanes("w_1")).toEqual([]);
      expect((await layout.listPanes("w_2")).map((pane) => pane.id)).toEqual([kept.id]);
      expect(
        await db.selectFrom("surfaces").select("id").where("id", "=", "w_1").execute(),
      ).toEqual([]);
      expect(heard).toEqual(["w_1"]);
    } finally {
      await db.destroy();
    }
  });

  test("the database cascades a deleted surface's panes", async () => {
    const { db, layout } = await setup();
    try {
      await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await db.deleteFrom("surfaces").where("id", "=", "w_1").execute();
      expect(await layout.listPanes("w_1")).toEqual([]);
    } finally {
      await db.destroy();
    }
  });
});

describe("reading surfaces", () => {
  test("a workspace that never held a pane reads as an empty surface", async () => {
    const { db, surfaces } = await setup();
    try {
      expect(await surfaces.get("w_1")).toEqual({ id: "w_1", kind: "workspace", root: null });
      expect(await surfaces.get("nowhere")).toBeNull();
      const kinds = (await surfaces.readAll()).map((read) => read.surface.id).sort();
      expect(kinds).toEqual(["w_1", "w_2"]);
    } finally {
      await db.destroy();
    }
  });

  test("the dock's sides read in their priority order", async () => {
    const { db, dock, surfaces } = await setup();
    try {
      await dock.seed([{ side: "right", panes: [{ type: "alpha" }] }]);
      expect((await dockSides(surfaces)).map((side) => side.side)).toEqual([
        "right",
        "top",
        "bottom",
        "left",
      ]);
    } finally {
      await db.destroy();
    }
  });
});
