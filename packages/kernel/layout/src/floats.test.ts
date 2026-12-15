import { describe, expect, test } from "bun:test";
import {
  emptyPaneDefinition,
  FLOAT_MAX_OFFSET,
  FLOAT_MAX_SIZE,
  FLOAT_MIN_HEIGHT,
  FLOAT_MIN_WIDTH,
  type PaneRegistry,
  panesOf,
} from "@pane-ade/core";
import { openDatabase, type PaneAdeDatabase } from "@pane-ade/db";
import {
  corruptStoredTree,
  createTestServices,
  createTestTables,
  paneIdsIn,
} from "./test-support.ts";

const registry: PaneRegistry = {
  alpha: emptyPaneDefinition("alpha"),
  beta: emptyPaneDefinition("beta"),
  sized: emptyPaneDefinition("sized", { floatSize: { w: 400, h: 300 } }),
  fixed: emptyPaneDefinition("fixed", { traits: { fixedSize: "fit" } }),
};

async function setup() {
  const db = openDatabase(":memory:");
  await createTestTables(db);
  return { db, ...createTestServices(db, registry) };
}

/** Every surface's stored tree names exactly the panes whose rows point at it. */
async function expectAgreement(db: PaneAdeDatabase): Promise<void> {
  const surfaces = await db.selectFrom("surfaces").select("id").execute();
  const panes = await db.selectFrom("panes").select(["id", "surface_id"]).execute();
  const tabs = await db
    .selectFrom("surface_nodes")
    .select(["surface_id", "pane_id"])
    .where("kind", "=", "pane-tab")
    .execute();
  for (const surface of surfaces) {
    const inTree = tabs
      .filter((tab) => tab.surface_id === surface.id)
      .map((tab) => tab.pane_id)
      .sort();
    const owned = panes
      .filter((pane) => pane.surface_id === surface.id)
      .map((pane) => pane.id)
      .sort();
    expect({ surface: surface.id, panes: inTree }).toEqual({ surface: surface.id, panes: owned });
  }
}

const floatIds = async (db: PaneAdeDatabase) =>
  (await db.selectFrom("surfaces").select("id").where("kind", "=", "float").execute()).map(
    (row) => row.id,
  );

describe("creating a floating pane", () => {
  test("opens a float holding the pane as its only tab, one cascade step per float", async () => {
    const { db, createPane, surfaces } = await setup();
    try {
      const first = await createPane({ type: "alpha", floating: true });
      const second = await createPane({ type: "sized", floating: true });
      const one = await surfaces.get(first.surfaceId);
      const two = await surfaces.get(second.surfaceId);
      expect(one).toMatchObject({ kind: "float", dx: 0, dy: 0, width: 560, height: 360, z: 1 });
      expect(two).toMatchObject({ kind: "float", dx: 24, dy: 24, width: 400, height: 300, z: 2 });
      expect(paneIdsIn(one?.root as never)).toEqual([first.id]);
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });

  test("a surface named together with floating is refused and nothing is written", async () => {
    const { db, createPane } = await setup();
    try {
      await expect(createPane({ surfaceId: "w_1", type: "alpha", floating: true })).rejects.toThrow(
        /names no surface/,
      );
      expect(await floatIds(db)).toEqual([]);
    } finally {
      await db.destroy();
    }
  });

  test("a pane type that stays in the dock is refused in a float and leaves no window", async () => {
    const { db, createPane } = await setup();
    try {
      await expect(createPane({ type: "fixed", floating: true })).rejects.toThrow(
        /stays in the dock/,
      );
      expect(await floatIds(db)).toEqual([]);
    } finally {
      await db.destroy();
    }
  });
});

describe("a pane type that stays in the dock", () => {
  test("is refused on a float named by surface id, floating or not", async () => {
    const { db, createPane } = await setup();
    try {
      const base = await createPane({ type: "alpha", floating: true });
      await expect(
        createPane({ surfaceId: base.surfaceId, type: "fixed", floating: false }),
      ).rejects.toThrow(/stays in the dock/);
      await expect(createPane({ surfaceId: base.surfaceId, type: "fixed" })).rejects.toThrow(
        /stays in the dock/,
      );
      expect(await db.selectFrom("panes").select("id").execute()).toEqual([{ id: base.id }]);
    } finally {
      await db.destroy();
    }
  });
});

describe("a float that cannot be read", () => {
  const insertFloat = (db: PaneAdeDatabase, id: string, geometry: boolean) =>
    db
      .insertInto("surfaces")
      .values({
        id,
        kind: "float",
        side: null,
        size: null,
        collapsed: null,
        ord: null,
        ...(geometry ? { dx: 0, dy: 0, width: 300, height: 200, z: 1 } : {}),
      })
      .execute();

  test("with no geometry is reported beside its surface and breaks no read", async () => {
    const { db, surfaces, createPane } = await setup();
    try {
      const good = await createPane({ type: "alpha", floating: true });
      await insertFloat(db, "f_bad", false);
      const reads = await surfaces.readAll();
      const bad = reads.find((read) => read.surface.id === "f_bad");
      expect(bad?.error).toMatch(/f_bad.*no geometry.*floating\.closeAll/);
      expect(reads.find((read) => read.surface.id === good.surfaceId)?.error).toBeUndefined();
      expect((await surfaces.read("f_bad"))?.error).toBeDefined();
    } finally {
      await db.destroy();
    }
  });

  test("with rows that make no tree names the float and the remedy", async () => {
    const { db, surfaces } = await setup();
    try {
      await insertFloat(db, "f_junk", true);
      await corruptStoredTree(db, "f_junk");
      const read = await surfaces.read("f_junk");
      expect(read?.error).toMatch(/f_junk.*unreadable.*floating\.closeAll/);
      expect(read?.surface).toMatchObject({ kind: "float", root: null, width: 300 });
    } finally {
      await db.destroy();
    }
  });

  test("is deleted by a reset, and the other windows stay", async () => {
    const { db, surfaces, createPane, resetLayout } = await setup();
    try {
      const good = await createPane({ type: "alpha", floating: true });
      await insertFloat(db, "f_bad", false);
      await resetLayout("f_bad");
      expect(await surfaces.read("f_bad")).toBeNull();
      expect(await floatIds(db)).toEqual([good.surfaceId]);
    } finally {
      await db.destroy();
    }
  });
});

describe("float stacking order", () => {
  test("creating and raising a float need the shared stacking lock", async () => {
    const { db, createPane, operations, surfaces } = await setup();
    try {
      const base = await createPane({ type: "alpha", floating: true });
      await expect(
        operations.run(["f_new"], (op) =>
          op.transaction((trx) => surfaces.createFloatIn(op, trx, "f_new", "alpha")),
        ),
      ).rejects.toThrow(/does not hold scope "float-order"/);
      await expect(
        operations.run([base.surfaceId], (op) =>
          op.transaction((trx) => surfaces.raiseIn(op, trx, base.surfaceId)),
        ),
      ).rejects.toThrow(/does not hold scope "float-order"/);
    } finally {
      await db.destroy();
    }
  });

  test("concurrent creations and raises never share a z", async () => {
    const { db, createPane, raise, surfaces } = await setup();
    try {
      const first = await createPane({ type: "alpha", floating: true });
      const second = await createPane({ type: "alpha", floating: true });
      await Promise.all([
        createPane({ type: "alpha", floating: true }),
        createPane({ type: "alpha", floating: true }),
        raise(first.surfaceId),
        raise(second.surfaceId),
        createPane({ type: "alpha", floating: true }),
      ]);
      const zs = (await surfaces.readAll())
        .map((read) => read.surface)
        .flatMap((surface) => (surface.kind === "float" ? [surface.z] : []));
      expect(zs).toHaveLength(5);
      expect(new Set(zs).size).toBe(zs.length);
    } finally {
      await db.destroy();
    }
  });
});

describe("a float behaves like a workspace", () => {
  test("splits, adds tabs and moves panes inside its window", async () => {
    const { db, createPane, splitPane, addTab, movePane, getLayout } = await setup();
    try {
      const base = await createPane({ type: "alpha", floating: true });
      const side = await splitPane(base.id, "horizontal");
      const tab = await addTab(base.id);
      expect(side?.surfaceId).toBe(base.surfaceId);
      expect(tab?.surfaceId).toBe(base.surfaceId);
      expect(panesOf(await getLayout(base.surfaceId)).sort()).toEqual(
        [base.id, side?.id as string, tab?.id as string].sort(),
      );
      expect(
        await movePane(tab?.id as string, { targetId: side?.id as string, zone: "bottom" }),
      ).toBe(true);
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });

  test("renames and sets the header of its panes", async () => {
    const { db, createPane, renamePane, renameTab, setStackHeader } = await setup();
    try {
      const base = await createPane({ type: "alpha", floating: true });
      expect(await renamePane(base.id, "named")).toBe(true);
      expect(await renameTab(base.id, "tab")).toBe(true);
      expect(await setStackHeader(base.id, "bottom")).toBe(true);
    } finally {
      await db.destroy();
    }
  });

  test("a pane of a float is not a tiled pane a dock seed can adopt", async () => {
    const { db, createPane, layout } = await setup();
    try {
      await createPane({ type: "beta", floating: true });
      expect(await layout.findTiledPaneOfType("beta", null)).toBeNull();
    } finally {
      await db.destroy();
    }
  });
});

describe("a float lives while it holds a pane", () => {
  test("closing its last pane deletes it in that transaction and announces its removal", async () => {
    const { db, createPane, removePane, surfaces, onChange } = await setup();
    try {
      const base = await createPane({ type: "alpha", floating: true });
      const seen: string[] = [];
      onChange((surfaceId) => seen.push(surfaceId));
      await removePane(base.id);
      expect(await surfaces.read(base.surfaceId)).toBeNull();
      expect(await floatIds(db)).toEqual([]);
      expect(seen).toContain(base.surfaceId);
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });

  test("closing one of two panes keeps the float", async () => {
    const { db, createPane, splitPane, removePane, getLayout } = await setup();
    try {
      const base = await createPane({ type: "alpha", floating: true });
      const other = await splitPane(base.id, "vertical");
      await removePane(base.id);
      expect(panesOf(await getLayout(base.surfaceId))).toEqual([other?.id as string]);
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });

  test("writing an empty tree to a float deletes it", async () => {
    const { db, createPane, setRoot, surfaces } = await setup();
    try {
      const base = await createPane({ type: "alpha", floating: true });
      await setRoot(base.surfaceId, null);
      expect(await surfaces.read(base.surfaceId)).toBeNull();
      expect(await db.selectFrom("panes").select("id").execute()).toEqual([]);
    } finally {
      await db.destroy();
    }
  });

  test("moving its only pane out deletes it", async () => {
    const { db, createPane, movePane, surfaces, layout } = await setup();
    try {
      const base = await createPane({ type: "alpha", floating: true });
      expect(await movePane(base.id, { surfaceId: "w_1" })).toBe(true);
      expect(await surfaces.read(base.surfaceId)).toBeNull();
      expect((await layout.getPane(base.id))?.surfaceId).toBe("w_1");
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });
});

describe("moving a pane into and out of floats", () => {
  test("round trips through a float, the dock and a workspace keep rows and trees in agreement", async () => {
    const { db, createPane, moveToFloat, movePane, dock, layout, getLayout } = await setup();
    try {
      await dock.seed([{ side: "left", panes: [{ type: "beta" }] }]);
      const stay = await createPane({ surfaceId: "w_1", type: "alpha" });
      const walker = await createPane({ surfaceId: "w_1", type: "alpha" });

      const floatId = await moveToFloat(walker.id);
      expect(floatId).toStartWith("f_");
      expect((await layout.getPane(walker.id))?.surfaceId).toBe(floatId as string);
      expect(panesOf(await getLayout("w_1"))).toEqual([stay.id]);
      await expectAgreement(db);

      expect(await movePane(walker.id, { surfaceId: "dock:left" })).toBe(true);
      expect(await floatIds(db)).toEqual([]);
      expect((await layout.getPane(walker.id))?.surfaceId).toBe("dock:left");
      await expectAgreement(db);

      const again = await moveToFloat(walker.id);
      expect(again).not.toBeNull();
      expect(await movePane(walker.id, { surfaceId: "w_2" })).toBe(true);
      expect((await layout.getPane(walker.id))?.surfaceId).toBe("w_2");
      expect(await floatIds(db)).toEqual([]);
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });

  test("a pane alone in its float stays where it is", async () => {
    const { db, createPane, moveToFloat } = await setup();
    try {
      const base = await createPane({ type: "alpha", floating: true });
      expect(await moveToFloat(base.id)).toBeNull();
      expect(await floatIds(db)).toEqual([base.surfaceId]);
    } finally {
      await db.destroy();
    }
  });

  test("a pane dropped from a float beside a workspace pane joins that stack", async () => {
    const { db, createPane, movePane, layout, getLayout } = await setup();
    try {
      const anchor = await createPane({ surfaceId: "w_1", type: "alpha" });
      const floating = await createPane({ type: "beta", floating: true });
      expect(await movePane(floating.id, { targetId: anchor.id, zone: "center" })).toBe(true);
      expect((await layout.getPane(floating.id))?.surfaceId).toBe("w_1");
      expect(panesOf(await getLayout("w_1")).sort()).toEqual([anchor.id, floating.id].sort());
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });

  test("a pane type that stays in the dock does not move into a float", async () => {
    const { db, dock, moveToFloat, layout } = await setup();
    try {
      await dock.seed([{ side: "top", panes: [{ type: "fixed" }] }]);
      const [fixed] = await layout.listPanes("dock:top");
      await expect(moveToFloat(fixed?.id as string)).rejects.toThrow(/stays in the dock/);
      expect(await floatIds(db)).toEqual([]);
      await expectAgreement(db);
    } finally {
      await db.destroy();
    }
  });
});

describe("float geometry and stacking", () => {
  test("setGeometry clamps to the bounds and returns what it stored", async () => {
    const { db, createPane, setGeometry, surfaces } = await setup();
    try {
      const base = await createPane({ type: "alpha", floating: true });
      const small = await setGeometry(base.surfaceId, { dx: 10.4, dy: -20, width: 10, height: 10 });
      expect(small).toMatchObject({
        dx: 10,
        dy: -20,
        width: FLOAT_MIN_WIDTH,
        height: FLOAT_MIN_HEIGHT,
      });
      const huge = await setGeometry(base.surfaceId, {
        dx: 1e9,
        dy: -1e9,
        width: 1e9,
        height: 1e9,
      });
      expect(huge).toMatchObject({
        dx: FLOAT_MAX_OFFSET,
        dy: -FLOAT_MAX_OFFSET,
        width: FLOAT_MAX_SIZE,
        height: FLOAT_MAX_SIZE,
      });
      expect(await surfaces.get(base.surfaceId)).toEqual(huge);
    } finally {
      await db.destroy();
    }
  });

  test("setGeometry on a surface that is not a float is refused", async () => {
    const { db, setGeometry } = await setup();
    try {
      await expect(setGeometry("w_1", { dx: 0, dy: 0, width: 300, height: 300 })).rejects.toThrow(
        /not a floating window/,
      );
    } finally {
      await db.destroy();
    }
  });

  test("raise puts a float above the others and leaves the top one alone", async () => {
    const { db, createPane, raise, surfaces, onChange } = await setup();
    try {
      const a = await createPane({ type: "alpha", floating: true });
      const b = await createPane({ type: "alpha", floating: true });
      const zOf = async (id: string) => ((await surfaces.get(id)) as { z: number }).z;
      expect(await zOf(a.surfaceId)).toBeLessThan(await zOf(b.surfaceId));
      await raise(a.surfaceId);
      expect(await zOf(a.surfaceId)).toBeGreaterThan(await zOf(b.surfaceId));
      const seen: string[] = [];
      onChange((surfaceId) => seen.push(surfaceId));
      const top = await zOf(a.surfaceId);
      await raise(a.surfaceId);
      expect(await zOf(a.surfaceId)).toBe(top);
      expect(seen).toEqual([]);
    } finally {
      await db.destroy();
    }
  });
});
