import { describe, expect, test } from "bun:test";
import { emptyPaneDefinition, type PaneRegistry, tabKey } from "@pane-ade/core";
import { openDatabase } from "@pane-ade/db";
import {
  createTestServices,
  createTestTables,
  insertPaneRow,
  markUnreadableTree,
  storedNodes,
} from "./test-support.ts";

const registry: PaneRegistry = { alpha: emptyPaneDefinition("alpha") };

const config = [
  { side: "left" as const, panes: [{ type: "alpha" }, { type: "alpha" }] },
  { side: "right" as const, panes: [{ type: "alpha" }] },
];

async function setup() {
  const db = openDatabase(":memory:");
  await createTestTables(db);
  return { db, ...createTestServices(db, registry) };
}

// A workspace whose migrated tree was unreadable: its panes exist, no row holds them
async function unreadableWorkspace() {
  const harness = await setup();
  const { db } = harness;
  for (const id of ["p_c", "p_a", "p_b"])
    await insertPaneRow(db, { id, surfaceId: "w_1", type: "alpha" });
  await markUnreadableTree(db, "w_1", "a stack has no tabs");
  return harness;
}

describe("a surface whose stored tree could not be converted", () => {
  test("is reported as an error beside an empty surface, never as an empty surface", async () => {
    const { db, surfaces } = await unreadableWorkspace();
    try {
      const read = await surfaces.read("w_1");
      expect(read?.surface).toEqual({ id: "w_1", kind: "workspace", root: null });
      expect(read?.error).toMatch(/w_1.*unreadable.*a stack has no tabs.*reset the layout/);
      const all = await surfaces.readAll();
      expect(all.find((entry) => entry.surface.id === "w_1")?.error).toBe(read?.error);
      await expect(surfaces.get("w_1")).rejects.toThrow(/a stack has no tabs/);
    } finally {
      await db.destroy();
    }
  });

  test("refuses every write until it is reset, and keeps its panes", async () => {
    const { db, layout, surfaces, setRoot, splitPane, addTab, activatePane, movePane, removePane } =
      await unreadableWorkspace();
    try {
      const before = await storedNodes(db);
      await expect(layout.createPane({ surfaceId: "w_1", type: "alpha" })).rejects.toThrow(
        /unreadable/,
      );
      await expect(
        setRoot("w_1", { type: "stack", tabs: [{ pane: "p_a" }], active: "p_a" }),
      ).rejects.toThrow(/unreadable/);
      await expect(splitPane("p_a", "horizontal")).rejects.toThrow(/unreadable/);
      await expect(addTab("p_a")).rejects.toThrow(/unreadable/);
      await expect(activatePane("p_a")).rejects.toThrow(/unreadable/);
      await expect(movePane("p_a", { surfaceId: "w_2" })).rejects.toThrow(/unreadable/);
      await expect(removePane("p_a")).rejects.toThrow(/unreadable/);
      expect(await storedNodes(db)).toBe(before);
      expect((await layout.listPanes("w_1")).map((pane) => pane.id).sort()).toEqual([
        "p_a",
        "p_b",
        "p_c",
      ]);
      expect((await surfaces.read("w_1"))?.error).toMatch(/unreadable/);
    } finally {
      await db.destroy();
    }
  });

  test("is cleared by a reset, which shows the panes it kept as tabs of one stack in pane order", async () => {
    const { db, surfaces, resetLayout, updatePane, createPane } = await unreadableWorkspace();
    try {
      await updatePane("p_c", { sort: 1 });
      await updatePane("p_a", { sort: 2 });
      await updatePane("p_b", { sort: 3 });
      await resetLayout("w_1");
      const read = await surfaces.read("w_1");
      expect(read?.error).toBeUndefined();
      expect(read?.surface.root).toEqual({
        type: "stack",
        tabs: [{ pane: "p_c" }, { pane: "p_a" }, { pane: "p_b" }],
        active: "p_c",
      });
      const created = await createPane({ surfaceId: "w_1", type: "alpha" });
      const root = (await surfaces.get("w_1"))?.root;
      expect(JSON.stringify(root)).toContain(created.id);
    } finally {
      await db.destroy();
    }
  });

  test("a reset of a workspace with no panes leaves it empty and readable", async () => {
    const { db, surfaces, resetLayout } = await setup();
    try {
      await db
        .insertInto("surfaces")
        .values({
          id: "w_3",
          kind: "workspace",
          side: null,
          size: null,
          collapsed: null,
          ord: null,
        })
        .execute();
      await markUnreadableTree(db, "w_3", "a split has no children");
      await resetLayout("w_3");
      expect(await surfaces.read("w_3")).toEqual({
        surface: { id: "w_3", kind: "workspace", root: null },
      });
    } finally {
      await db.destroy();
    }
  });

  test("a dock side keeps its panes unseen: no repair refills it, and the dock reset is its recovery", async () => {
    const { db, dock, layout, surfaces } = await setup();
    try {
      await dock.seed(config);
      await markUnreadableTree(db, "dock:left", "a stack has no tabs");
      const before = await storedNodes(db);
      const read = await surfaces.read("dock:left");
      expect(read?.error).toMatch(/dock:left.*a stack has no tabs.*reset the dock/);
      await dock.get();
      await dock.heal();
      expect(await storedNodes(db)).toBe(before);
      expect((await surfaces.read("dock:left"))?.surface.root).toBeNull();
      await expect(layout.createPane({ surfaceId: "dock:left", type: "alpha" })).rejects.toThrow(
        /unreadable/,
      );
      await dock.reset(config, async () => {});
      const after = await dock.get();
      expect((await surfaces.read("dock:left"))?.error).toBeUndefined();
      const left = after.sides.find((side) => side.side === "left");
      expect(left?.root?.type).toBe("stack");
    } finally {
      await db.destroy();
    }
  });

  test("a float is reported with its remedy, and a reset deletes it with its panes", async () => {
    const { db, createPane, layout, surfaces, resetLayout } = await setup();
    try {
      const pane = await createPane({ type: "alpha", floating: true });
      await markUnreadableTree(db, pane.surfaceId, "a stack has no tabs");
      const read = await surfaces.read(pane.surfaceId);
      expect(read?.surface.kind).toBe("float");
      expect(read?.error).toMatch(/a stack has no tabs.*floating\.closeAll/);
      await resetLayout(pane.surfaceId);
      expect(await surfaces.read(pane.surfaceId)).toBeNull();
      expect(await layout.getPane(pane.id)).toBeNull();
    } finally {
      await db.destroy();
    }
  });

  test("resetting a healthy workspace shows its panes as one stack too", async () => {
    const { db, createPane, surfaces, resetLayout, splitPane } = await setup();
    try {
      const first = await createPane({ surfaceId: "w_1", type: "alpha" });
      const second = await splitPane(first.id, "horizontal");
      expect((await surfaces.get("w_1"))?.root?.type).toBe("split");
      await resetLayout("w_1");
      const root = (await surfaces.get("w_1"))?.root;
      expect(root?.type).toBe("stack");
      const keys = root?.type === "stack" ? root.tabs.map(tabKey).sort() : [];
      expect(keys).toEqual([first.id, second?.id ?? ""].sort());
    } finally {
      await db.destroy();
    }
  });
});
