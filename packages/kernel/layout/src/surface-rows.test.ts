import { describe, expect, test } from "bun:test";
import {
  emptyPaneDefinition,
  type LayoutNode,
  PaneAdeError,
  type PaneRegistry,
  STACK_HEADERS,
  type Tab,
  tabKey,
} from "@pane-ade/core";
import { openDatabase, type PaneAdeDatabase, type PaneAdeExecutor } from "@pane-ade/db";
import { sql } from "kysely";
import { assembleTree, orphanPanesIn, replaceTreeIn, rowsOfTree } from "./surface-nodes.ts";
import {
  createTestServices,
  createTestTables,
  insertPaneRow,
  storedNodes,
} from "./test-support.ts";
import { MAX_DEPTH, normalizeLayoutTree } from "./tree.ts";

const registry: PaneRegistry = { alpha: emptyPaneDefinition("alpha") };

// The surfaces of `w_1`, `w_2` and a third one exist, so a write to them fails on its own key and
// not on a missing surface
async function setup() {
  const db = openDatabase(":memory:");
  await createTestTables(db);
  for (const id of ["w_1", "w_2", "w_3"]) {
    await db
      .insertInto("surfaces")
      .values({ id, kind: "workspace", side: null, size: null, collapsed: null, ord: null })
      .execute();
  }
  return { db, ...createTestServices(db, registry) };
}

// Mulberry32: a small seeded generator, so a failing tree can be replayed from its seed
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Generated {
  root: LayoutNode;
  paneIds: string[];
}

// A random tree of splits, stacks, pane tabs and layout tabs, with titles and headers
function randomTree(seed: number): Generated {
  const rand = seeded(seed);
  const below = (limit: number) => Math.floor(rand() * limit);
  const paneIds: string[] = [];
  let tabCount = 0;
  const maybeTitle = (): { title?: string } => (rand() < 0.3 ? { title: `T${below(99)}` } : {});

  const stack = (depth: number): LayoutNode => {
    const tabs: Tab[] = Array.from({ length: 1 + below(4) }, (): Tab => {
      if (depth < 4 && rand() < 0.3) {
        tabCount += 1;
        return { id: `tabs_${tabCount}`, layout: node(depth + 1), ...maybeTitle() };
      }
      const pane = `p_${paneIds.length + 1}`;
      paneIds.push(pane);
      return { pane, ...maybeTitle() };
    });
    const shown = tabs[below(tabs.length)] as Tab;
    const header = rand() < 0.3 ? STACK_HEADERS[below(STACK_HEADERS.length)] : undefined;
    return { type: "stack", tabs, active: tabKey(shown), ...(header ? { header } : {}) };
  };

  const node = (depth: number): LayoutNode => {
    if (depth >= 4 || rand() < 0.55) return stack(depth);
    const children = Array.from({ length: 2 + below(2) }, () => node(depth + 1));
    return { type: "split", dir: rand() < 0.5 ? "horizontal" : "vertical", children };
  };

  return { root: node(0), paneIds };
}

const SEEDS = Array.from({ length: 300 }, (_, index) => index + 1);

describe("a tree as rows", () => {
  test("assembling the rows of a normalized tree gives the tree back, for 300 random trees", () => {
    for (const seed of SEEDS) {
      const { root, paneIds } = randomTree(seed);
      const normalized = normalizeLayoutTree(root, new Set(paneIds));
      const rows = rowsOfTree("s", normalized);
      expect({ seed, tree: assembleTree(rows) }).toEqual({ seed, tree: normalized });
    }
  });

  test("the rows come parents first, with consecutive positions under each parent", () => {
    for (const seed of SEEDS) {
      const { root, paneIds } = randomTree(seed);
      const rows = rowsOfTree("s", normalizeLayoutTree(root, new Set(paneIds)));
      const seen = new Set<string>();
      const next = new Map<string | null, number>();
      for (const row of rows) {
        if (row.parent_id !== null) expect(seen.has(row.parent_id)).toBe(true);
        expect(row.position).toBe(next.get(row.parent_id) ?? 0);
        next.set(row.parent_id, row.position + 1);
        seen.add(row.id);
      }
      expect(rows.filter((row) => row.parent_id === null)).toHaveLength(1);
    }
  });

  test("saving a tree and reading it back gives the normalized tree, for 300 random trees", async () => {
    for (const seed of SEEDS) {
      // Each tree starts from a database of its own, so no earlier tree's panes or rows are left to clear.
      const { db, setRoot, getLayout } = await setup();
      try {
        const { root, paneIds } = randomTree(seed);
        for (const id of paneIds) {
          await insertPaneRow(db, { id, surfaceId: "w_1", type: "alpha" });
        }
        await setRoot("w_1", root);
        // What is read back is normalized: the normalizer changes nothing in it.
        const stored = await getLayout("w_1");
        const normalized = normalizeLayoutTree(stored as LayoutNode, new Set(paneIds));
        expect({ seed, tree: stored }).toEqual({ seed, tree: normalized });
        // A tree stored once is stored the same way again.
        await setRoot("w_1", normalized);
        expect({ seed, tree: await getLayout("w_1") }).toEqual({ seed, tree: normalized });
      } finally {
        await db.destroy();
      }
    }
  });
});

async function stackIdOf(db: PaneAdeDatabase, surfaceId: string): Promise<string> {
  const row = await db
    .selectFrom("surface_nodes")
    .select("id")
    .where("surface_id", "=", surfaceId)
    .where("kind", "=", "stack")
    .executeTakeFirstOrThrow();
  return row.id;
}

const insertTab = (ex: PaneAdeExecutor, surfaceId: string, parent: string, paneId: string) =>
  sql`
    INSERT INTO surface_nodes (id, surface_id, parent_id, position, kind, pane_id)
    VALUES (${paneId}, ${surfaceId}, ${parent}, 5, 'pane-tab', ${paneId})
  `.execute(ex);

describe("the database keeps a pane in one place", () => {
  test("a pane cannot be in two trees, or twice in one", async () => {
    const { db, layout } = await setup();
    try {
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const other = await layout.createPane({ surfaceId: "w_2", type: "alpha" });
      const here = await stackIdOf(db, "w_1");
      await expect(insertTab(db, "w_1", here, pane.id)).rejects.toThrow(/UNIQUE constraint failed/);
      await expect(insertTab(db, "w_2", await stackIdOf(db, "w_2"), pane.id)).rejects.toThrow(
        /UNIQUE constraint failed/,
      );
      await expect(
        sql`
          INSERT INTO surface_nodes (id, surface_id, parent_id, position, kind, pane_id)
          VALUES ('another-key', 'w_1', ${here}, 5, 'pane-tab', ${pane.id})
        `.execute(db),
      ).rejects.toThrow(/CHECK constraint failed/);
      const tabs = await db
        .selectFrom("surface_nodes")
        .select("pane_id")
        .where("kind", "=", "pane-tab")
        .execute();
      expect(tabs.map((tab) => tab.pane_id).sort()).toEqual([other.id, pane.id].sort());
    } finally {
      await db.destroy();
    }
  });

  test("a tab cannot sit on a surface other than its pane's owner, even through raw SQL", async () => {
    const { db, layout } = await setup();
    try {
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await expect(
        db.transaction().execute(async (trx) => {
          await sql`DELETE FROM surface_nodes WHERE pane_id = ${pane.id}`.execute(trx);
          await sql`
            INSERT INTO surface_nodes (id, surface_id, parent_id, position, kind, active_id)
            VALUES ('n_x', 'w_3', NULL, 0, 'stack', ${pane.id})
          `.execute(trx);
          await insertTab(trx, "w_3", "n_x", pane.id);
        }),
      ).rejects.toThrow(/FOREIGN KEY constraint failed/);
      expect((await layout.getPane(pane.id))?.surfaceId).toBe("w_1");
      const stranded = await db
        .selectFrom("surface_nodes")
        .select("id")
        .where("surface_id", "=", "w_3")
        .execute();
      expect(stranded).toEqual([]);
    } finally {
      await db.destroy();
    }
  });

  test("a half-move fails at commit: the pane's owner changed and its tab did not", async () => {
    const { db, layout } = await setup();
    try {
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const attempt = db.transaction().execute(async (trx) => {
        await sql`UPDATE panes SET surface_id = 'w_2' WHERE id = ${pane.id}`.execute(trx);
      });
      await expect(attempt).rejects.toThrow(/FOREIGN KEY constraint failed/);
      expect((await layout.getPane(pane.id))?.surfaceId).toBe("w_1");
    } finally {
      await db.destroy();
    }
  });

  test("a half-move fails at commit: the tab changed and the pane's owner did not", async () => {
    const { db, layout } = await setup();
    try {
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const attempt = db.transaction().execute(async (trx) => {
        await sql`DELETE FROM surface_nodes WHERE surface_id = 'w_1'`.execute(trx);
        await sql`
          INSERT INTO surface_nodes (id, surface_id, parent_id, position, kind, active_id)
          VALUES ('n_x', 'w_2', NULL, 0, 'stack', ${pane.id})
        `.execute(trx);
        await insertTab(trx, "w_2", "n_x", pane.id);
      });
      await expect(attempt).rejects.toThrow(/FOREIGN KEY constraint failed/);
      expect((await layout.getPane(pane.id))?.surfaceId).toBe("w_1");
      expect(await stackIdOf(db, "w_1")).toBeString();
    } finally {
      await db.destroy();
    }
  });

  test("a move that forgets to remove the old tab fails when the new one is inserted", async () => {
    const { db, layout } = await setup();
    try {
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const attempt = db.transaction().execute(async (trx) => {
        await sql`UPDATE panes SET surface_id = 'w_2' WHERE id = ${pane.id}`.execute(trx);
        await sql`
          INSERT INTO surface_nodes (id, surface_id, parent_id, position, kind, active_id)
          VALUES ('n_x', 'w_2', NULL, 0, 'stack', ${pane.id})
        `.execute(trx);
        await insertTab(trx, "w_2", "n_x", pane.id);
      });
      await expect(attempt).rejects.toThrow(/UNIQUE constraint failed/);
      expect((await layout.getPane(pane.id))?.surfaceId).toBe("w_1");
    } finally {
      await db.destroy();
    }
  });

  test("a whole move, the owner and the tab together, commits", async () => {
    const { db, layout } = await setup();
    try {
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await db.transaction().execute(async (trx) => {
        await sql`UPDATE panes SET surface_id = 'w_2' WHERE id = ${pane.id}`.execute(trx);
        await sql`DELETE FROM surface_nodes WHERE surface_id = 'w_1'`.execute(trx);
        await sql`
          INSERT INTO surface_nodes (id, surface_id, parent_id, position, kind, active_id)
          VALUES ('n_x', 'w_2', NULL, 0, 'stack', ${pane.id})
        `.execute(trx);
        await insertTab(trx, "w_2", "n_x", pane.id);
      });
      expect((await layout.getPane(pane.id))?.surfaceId).toBe("w_2");
    } finally {
      await db.destroy();
    }
  });

  test("the service moves a pane across surfaces with row and tab together", async () => {
    const { db, layout, movePane, getLayout } = await setup();
    try {
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      expect(await movePane(pane.id, { surfaceId: "w_2" })).toBe(true);
      expect((await layout.getPane(pane.id))?.surfaceId).toBe("w_2");
      expect(await getLayout("w_1")).toBeNull();
      expect(await getLayout("w_2")).toEqual({
        type: "stack",
        tabs: [{ pane: pane.id }],
        active: pane.id,
      });
    } finally {
      await db.destroy();
    }
  });

  test("a row must name a parent on its own surface", async () => {
    const { db, layout } = await setup();
    try {
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await layout.createPane({ surfaceId: "w_2", type: "alpha" });
      await insertPaneRow(db, { id: "p_loose", surfaceId: "w_1", type: "alpha" });
      await expect(insertTab(db, "w_1", await stackIdOf(db, "w_2"), "p_loose")).rejects.toThrow(
        /FOREIGN KEY/,
      );
      await expect(
        sql`
          INSERT INTO surface_nodes (id, surface_id, parent_id, position, kind, active_id)
          VALUES ('n_y', 'w_1', ${await stackIdOf(db, "w_2")}, 9, 'stack', ${pane.id})
        `.execute(db),
      ).rejects.toThrow(/FOREIGN KEY/);
    } finally {
      await db.destroy();
    }
  });

  test("a surface has one root", async () => {
    const { db, layout } = await setup();
    try {
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await expect(
        sql`
          INSERT INTO surface_nodes (id, surface_id, parent_id, position, kind, active_id)
          VALUES ('n_second', 'w_1', NULL, 0, 'stack', ${pane.id})
        `.execute(db),
      ).rejects.toThrow(/UNIQUE constraint failed/);
    } finally {
      await db.destroy();
    }
  });

  test("two children cannot share a place under one parent", async () => {
    const { db, layout } = await setup();
    try {
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await insertPaneRow(db, { id: "p_second", surfaceId: "w_1", type: "alpha" });
      const { position } = await db
        .selectFrom("surface_nodes")
        .select("position")
        .where("pane_id", "=", pane.id)
        .executeTakeFirstOrThrow();
      await expect(
        sql`
          INSERT INTO surface_nodes (id, surface_id, parent_id, position, kind, pane_id)
          VALUES ('p_second', 'w_1', ${await stackIdOf(db, "w_1")}, ${position}, 'pane-tab', 'p_second')
        `.execute(db),
      ).rejects.toThrow(/UNIQUE constraint failed/);
    } finally {
      await db.destroy();
    }
  });

  test("a row whose columns do not fit its kind is refused", async () => {
    const { db, layout } = await setup();
    try {
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const stack = await stackIdOf(db, "w_1");
      const refuse = (values: string) =>
        expect(
          sql
            .raw(
              `INSERT INTO surface_nodes (id, surface_id, parent_id, position, kind, dir, header, title, active_id, pane_id) VALUES ${values}`,
            )
            .execute(db),
        ).rejects.toThrow(/CHECK constraint failed/);
      await refuse(`('c1', 'w_1', '${stack}', 7, 'grid', NULL, NULL, NULL, NULL, NULL)`);
      await refuse(`('c2', 'w_1', '${stack}', 7, 'split', NULL, NULL, NULL, NULL, NULL)`);
      await refuse(`('c3', 'w_1', '${stack}', 7, 'split', 'diagonal', NULL, NULL, NULL, NULL)`);
      await refuse(`('c4', 'w_1', '${stack}', 7, 'stack', NULL, NULL, NULL, NULL, NULL)`);
      await refuse(`('c5', 'w_1', '${stack}', 7, 'stack', NULL, 'middle', NULL, 'x', NULL)`);
      await refuse(`('c6', 'w_1', '${stack}', 7, 'pane-tab', NULL, NULL, NULL, NULL, NULL)`);
      await refuse(
        `('${pane.id}', 'w_1', '${stack}', 7, 'pane-tab', 'vertical', NULL, NULL, NULL, '${pane.id}')`,
      );
      await refuse(`('c8', 'w_1', '${stack}', 7, 'layout-tab', NULL, NULL, '', NULL, NULL)`);
      await refuse(`('c9', 'w_1', NULL, 0, 'pane-tab', NULL, NULL, NULL, NULL, '${pane.id}')`);
    } finally {
      await db.destroy();
    }
  });
});

describe("deletes cascade through the rows", () => {
  const rowCount = async (db: PaneAdeDatabase, surfaceId: string) =>
    (
      await db
        .selectFrom("surface_nodes")
        .select("id")
        .where("surface_id", "=", surfaceId)
        .execute()
    ).length;

  test("deleting a pane deletes its tab", async () => {
    const { db, layout } = await setup();
    try {
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await sql`DELETE FROM panes WHERE id = ${pane.id}`.execute(db);
      const tabs = await db
        .selectFrom("surface_nodes")
        .select("id")
        .where("kind", "=", "pane-tab")
        .execute();
      expect(tabs).toEqual([]);
    } finally {
      await db.destroy();
    }
  });

  test("deleting a surface deletes its rows and no other surface's", async () => {
    const { db, layout } = await setup();
    try {
      await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const kept = await layout.createPane({ surfaceId: "w_2", type: "alpha" });
      await sql`DELETE FROM surfaces WHERE id = 'w_1'`.execute(db);
      expect(await rowCount(db, "w_1")).toBe(0);
      expect(await rowCount(db, "w_2")).toBe(2);
      expect((await layout.getPane(kept.id))?.surfaceId).toBe("w_2");
    } finally {
      await db.destroy();
    }
  });

  test("deleting a workspace through the service removes its rows with its panes", async () => {
    const { db, layout, operations, surfaces, splitPane } = await setup();
    try {
      const first = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await splitPane(first.id, "horizontal");
      await layout.createPane({ surfaceId: "w_2", type: "alpha" });
      await operations.run(["w_1"], (op) =>
        op.transaction((trx) => surfaces.removeIn(op, trx, "w_1")),
      );
      expect(await rowCount(db, "w_1")).toBe(0);
      expect(await layout.listPanes("w_1")).toEqual([]);
      expect(await rowCount(db, "w_2")).toBe(2);
    } finally {
      await db.destroy();
    }
  });

  test("deleting a layout tab deletes the layout it holds", async () => {
    const { db, layout, setRoot } = await setup();
    try {
      const [a, b, c] = [
        await layout.createPane({ surfaceId: "w_1", type: "alpha" }),
        await layout.createPane({ surfaceId: "w_1", type: "alpha" }),
        await layout.createPane({ surfaceId: "w_1", type: "alpha" }),
      ];
      await setRoot("w_1", {
        type: "stack",
        tabs: [
          { pane: a.id },
          {
            id: "tabs_keep",
            layout: {
              type: "split",
              dir: "horizontal",
              children: [
                { type: "stack", tabs: [{ pane: b.id }], active: b.id },
                { type: "stack", tabs: [{ pane: c.id }], active: c.id },
              ],
            },
          },
        ],
        active: a.id,
      });
      await sql`DELETE FROM surface_nodes WHERE id = 'tabs_keep'`.execute(db);
      const left = await db
        .selectFrom("surface_nodes")
        .select("kind")
        .where("surface_id", "=", "w_1")
        .execute();
      expect(left.map((row) => row.kind).sort()).toEqual(["pane-tab", "stack"]);
    } finally {
      await db.destroy();
    }
  });
});

// Stacks with no tab and splits with fewer than two children: what a closed pane leaves behind
async function loose(ex: PaneAdeExecutor): Promise<string[]> {
  const rows = await sql<{ id: string }>`
    SELECT n.id FROM surface_nodes n
    WHERE (n.kind = 'stack' OR n.kind = 'layout-tab')
        AND NOT EXISTS (SELECT 1 FROM surface_nodes c WHERE c.parent_id = n.id)
      OR n.kind = 'split' AND (SELECT count(*) FROM surface_nodes c WHERE c.parent_id = n.id) < 2
  `.execute(ex);
  return rows.rows.map((row) => row.id);
}

describe("closing a pane collapses its surface's tree in the same transaction", () => {
  test("a workspace pane", async () => {
    const { db, layout, operations, splitPane, getLayout } = await setup();
    try {
      const first = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const second = await splitPane(first.id, "horizontal");
      if (!second) throw new Error("the split created no pane");
      expect((await getLayout("w_1"))?.type).toBe("split");
      const inside = await operations.run(["w_1"], (op) =>
        op.transaction(async (trx) => {
          await layout.removePaneIn(op, trx, second.id);
          return loose(trx);
        }),
      );
      expect(inside).toEqual([]);
      expect(await getLayout("w_1")).toEqual({
        type: "stack",
        tabs: [{ pane: first.id }],
        active: first.id,
      });
    } finally {
      await db.destroy();
    }
  });

  test("a workspace pane in a layout tab settles the tab into its pane", async () => {
    const { db, layout, operations, setRoot, getLayout } = await setup();
    try {
      const [a, b] = [
        await layout.createPane({ surfaceId: "w_1", type: "alpha" }),
        await layout.createPane({ surfaceId: "w_1", type: "alpha" }),
      ];
      await setRoot("w_1", {
        type: "stack",
        tabs: [
          {
            id: "tabs_g",
            layout: {
              type: "split",
              dir: "vertical",
              children: [
                { type: "stack", tabs: [{ pane: a.id }], active: a.id },
                { type: "stack", tabs: [{ pane: b.id }], active: b.id },
              ],
            },
          },
        ],
        active: "tabs_g",
      });
      const inside = await operations.run(["w_1"], (op) =>
        op.transaction(async (trx) => {
          await layout.removePaneIn(op, trx, b.id);
          return loose(trx);
        }),
      );
      expect(inside).toEqual([]);
      expect(await getLayout("w_1")).toEqual({
        type: "stack",
        tabs: [{ pane: a.id }],
        active: a.id,
      });
    } finally {
      await db.destroy();
    }
  });

  test("a dock pane", async () => {
    const { db, dock, layout, operations, surfaces } = await setup();
    try {
      await dock.seed([
        { side: "left", split: "horizontal", panes: [{ type: "alpha" }, { type: "alpha" }] },
      ]);
      const [first, second] = (await dock.panes()).map((pane) => pane.id) as [string, string];
      expect((await surfaces.get("dock:left"))?.root?.type).toBe("split");
      const inside = await operations.run(["dock:left"], (op) =>
        op.transaction(async (trx) => {
          await layout.removePaneIn(op, trx, second);
          return loose(trx);
        }),
      );
      expect(inside).toEqual([]);
      expect((await surfaces.get("dock:left"))?.root).toEqual({
        type: "stack",
        tabs: [{ pane: first }],
        active: first,
      });
    } finally {
      await db.destroy();
    }
  });

  test("a float pane, and the float goes with its last pane", async () => {
    const { db, createPane, layout, operations, splitPane, surfaces, removePane } = await setup();
    try {
      const first = await createPane({ type: "alpha", floating: true });
      const second = await splitPane(first.id, "horizontal");
      if (!second) throw new Error("the split created no pane");
      expect((await surfaces.get(first.surfaceId))?.root?.type).toBe("split");
      const inside = await operations.run([first.surfaceId], (op) =>
        op.transaction(async (trx) => {
          await layout.removePaneIn(op, trx, second.id);
          return loose(trx);
        }),
      );
      expect(inside).toEqual([]);
      expect((await surfaces.get(first.surfaceId))?.root).toEqual({
        type: "stack",
        tabs: [{ pane: first.id }],
        active: first.id,
      });
      await removePane(first.id);
      expect(await surfaces.get(first.surfaceId)).toBeNull();
      expect(
        await db
          .selectFrom("surface_nodes")
          .select("id")
          .where("surface_id", "=", first.surfaceId)
          .execute(),
      ).toEqual([]);
    } finally {
      await db.destroy();
    }
  });

  test("a closed pane that was a stack's active tab hands the stack its first tab", async () => {
    const { db, layout, addTab, getLayout, removePane } = await setup();
    try {
      const first = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const second = await addTab(first.id);
      if (!second) throw new Error("add-tab created no pane");
      expect(await getLayout("w_1")).toEqual({
        type: "stack",
        tabs: [{ pane: first.id }, { pane: second.id }],
        active: second.id,
      });
      await removePane(second.id);
      expect(await getLayout("w_1")).toEqual({
        type: "stack",
        tabs: [{ pane: first.id }],
        active: first.id,
      });
    } finally {
      await db.destroy();
    }
  });
});

describe("panes no tab holds", () => {
  test("are found by a join, in the order their surface lists them", async () => {
    const { db, layout } = await setup();
    try {
      const held = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await insertPaneRow(db, { id: "lost_b", surfaceId: "w_1", type: "alpha" });
      await insertPaneRow(db, { id: "lost_a", surfaceId: "w_2", type: "alpha" });
      expect(await orphanPanesIn(db, ["w_1", "w_2"])).toEqual([
        { id: "lost_a", surfaceId: "w_2" },
        { id: "lost_b", surfaceId: "w_1" },
      ]);
      expect(await orphanPanesIn(db, ["w_2"])).toEqual([{ id: "lost_a", surfaceId: "w_2" }]);
      expect(await orphanPanesIn(db, [])).toEqual([]);
      expect((await orphanPanesIn(db, ["w_1"])).map((pane) => pane.id)).not.toContain(held.id);
    } finally {
      await db.destroy();
    }
  });
});

type Damage = (db: PaneAdeDatabase, tabs: [string, string, string]) => Promise<unknown>;

// Three panes as the tabs of one stack on w_1, then damage the rows as a bug or an edit by hand could
async function damaged(damage: Damage) {
  const harness = await setup();
  const { db, layout, addTab } = harness;
  const first = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
  const second = await addTab(first.id);
  const third = second ? await addTab(second.id) : null;
  if (!second || !third) throw new Error("add-tab created no pane");
  const tabs: [string, string, string] = [first.id, second.id, third.id];
  await damage(db, tabs);
  return { ...harness, tabs };
}

describe("closing a pane on a tree that is damaged for another reason", () => {
  const cases: [string, Damage, RegExp][] = [
    [
      "a row no tab path reaches",
      (db, [first]) =>
        sql`
          INSERT INTO surface_nodes (id, surface_id, parent_id, position, kind, active_id)
          VALUES ('n_lost', 'w_1', ${first}, 0, 'stack', 'x')
        `.execute(db),
      /not part of the tree/,
    ],
    [
      "an active tab the stack does not hold",
      (db) => sql`UPDATE surface_nodes SET active_id = 'ghost' WHERE kind = 'stack'`.execute(db),
      /shows a tab it does not hold/,
    ],
    [
      "a split sitting in a stack",
      (db) =>
        sql`
          INSERT INTO surface_nodes (id, surface_id, parent_id, position, kind, dir)
          SELECT 'n_odd', 'w_1', id, 9, 'split', 'horizontal' FROM surface_nodes WHERE kind = 'stack'
        `.execute(db),
      /sits in a stack/,
    ],
  ];

  for (const [name, damage, message] of cases) {
    test(`${name} makes the close throw and write nothing`, async () => {
      const { db, layout, tabs, removePane } = await damaged(damage);
      try {
        const before = await storedNodes(db);
        await expect(removePane(tabs[2])).rejects.toThrow(message);
        expect(await storedNodes(db)).toBe(before);
        expect(await layout.getPane(tabs[2])).not.toBeNull();
      } finally {
        await db.destroy();
      }
    });
  }

  test("a close on an intact tree still collapses what the pane leaves", async () => {
    const { db, tabs, getLayout, removePane } = await damaged(async () => {});
    try {
      await removePane(tabs[2]);
      expect(await getLayout("w_1")).toEqual({
        type: "stack",
        tabs: [{ pane: tabs[0] }, { pane: tabs[1] }],
        active: tabs[0],
      });
    } finally {
      await db.destroy();
    }
  });
});

describe("a tree deeper than the normalizer allows", () => {
  const nested = (depth: number): LayoutNode => {
    let node: LayoutNode = { type: "stack", tabs: [{ pane: "p_1" }], active: "p_1" };
    for (let level = 0; level < depth; level += 1) {
      const pane = `p_${level + 2}`;
      node = {
        type: "split",
        dir: level % 2 === 0 ? "horizontal" : "vertical",
        children: [node, { type: "stack", tabs: [{ pane }], active: pane }],
      };
    }
    return node;
  };

  test("is read up to the limit and refused beyond it", () => {
    expect(assembleTree(rowsOfTree("s", nested(MAX_DEPTH)))).not.toBeNull();
    expect(() => assembleTree(rowsOfTree("s", nested(MAX_DEPTH + 1)))).toThrow(/too deeply nested/);
  });
});

describe("a tab key that cannot be stored", () => {
  test("a pane whose tab another surface holds is named, with its owner", async () => {
    const { db, layout } = await setup();
    try {
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await expect(
        replaceTreeIn(db, "w_2", { type: "stack", tabs: [{ pane: pane.id }], active: pane.id }),
      ).rejects.toThrow(
        new RegExp(`pane ${pane.id} has its tab on surface w_1.*owned by surface w_1.*w_2`),
      );
    } finally {
      await db.destroy();
    }
  });

  test("a layout tab another surface holds is a key held twice, naming that surface", async () => {
    const { db, layout } = await setup();
    try {
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const tabbed = (id: string): LayoutNode => ({
        type: "stack",
        tabs: [{ id: "tabs_k", layout: { type: "stack", tabs: [{ pane: id }], active: id } }],
        active: "tabs_k",
      });
      await replaceTreeIn(db, "w_1", tabbed(pane.id));
      await expect(replaceTreeIn(db, "w_2", tabbed("p_other"))).rejects.toThrow(
        /tab tabs_k more than once: surface w_1 holds it/,
      );
    } finally {
      await db.destroy();
    }
  });

  test("a key repeated inside one tree is a key held twice", async () => {
    const { db, layout } = await setup();
    try {
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await expect(
        replaceTreeIn(db, "w_1", {
          type: "stack",
          tabs: [{ pane: pane.id }, { pane: pane.id }],
          active: pane.id,
        }),
      ).rejects.toThrow(new RegExp(`tab ${pane.id} more than once$`));
    } finally {
      await db.destroy();
    }
  });

  test("a pane handed to another surface without its tab fails the operation as a named error", async () => {
    const { db, layout, operations } = await setup();
    try {
      const pane = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const attempt = () =>
        operations.run(["w_1", "w_2"], (op) =>
          op.transaction(async (trx) => {
            await sql`UPDATE panes SET surface_id = 'w_2' WHERE id = ${pane.id}`.execute(trx);
          }),
        );
      await expect(attempt()).rejects.toThrow(PaneAdeError);
      await expect(attempt()).rejects.toThrow(
        new RegExp(`pane ${pane.id} belongs to surface w_2 but its tab is on surface w_1`),
      );
      expect((await layout.getPane(pane.id))?.surfaceId).toBe("w_1");
    } finally {
      await db.destroy();
    }
  });
});
