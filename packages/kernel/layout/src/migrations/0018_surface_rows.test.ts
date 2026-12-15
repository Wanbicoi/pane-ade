import { describe, expect, test } from "bun:test";
import type { LayoutNode } from "@pane-ade/core";
import { addLogSink, type LogEntry } from "@pane-ade/core/logger";
import { sql } from "kysely";
import { assembleTree, type StoredNode } from "../surface-nodes.ts";
import { openLegacyDatabase } from "../test-support.ts";
import { Migration0018 } from "./0018_surface_rows.ts";

const stack = (active: string, ...ids: string[]) => ({
  type: "stack",
  tabs: ids.map((pane) => ({ pane })),
  active,
});

type Db = Awaited<ReturnType<typeof setup>>;

// The database as the schema before rows left it: the tree is JSON in `surfaces.root`
async function setup(input: {
  surfaces: Record<string, unknown>;
  /** pane id to the surface that owns it */
  panes: Record<string, string>;
  kinds?: Record<string, string>;
}) {
  const db = openLegacyDatabase();
  await sql`
    CREATE TABLE surfaces (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, side TEXT, size INTEGER, collapsed INTEGER,
      ord INTEGER, root TEXT, dx INTEGER, dy INTEGER, width INTEGER, height INTEGER, z INTEGER
    )
  `.execute(db);
  await sql`
    CREATE TABLE panes (
      id TEXT PRIMARY KEY,
      surface_id TEXT NOT NULL REFERENCES surfaces (id) ON DELETE CASCADE,
      type TEXT NOT NULL, title TEXT, config TEXT NOT NULL DEFAULT '{}',
      sort INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      opened_by TEXT REFERENCES panes (id) ON DELETE SET NULL
    )
  `.execute(db);
  for (const [id, root] of Object.entries(input.surfaces)) {
    const raw = root === null || typeof root === "string" ? root : JSON.stringify(root);
    const kind = input.kinds?.[id] ?? "workspace";
    await sql`INSERT INTO surfaces (id, kind, root) VALUES (${id}, ${kind}, ${raw})`.execute(db);
  }
  for (const [id, surface] of Object.entries(input.panes)) {
    await sql`
      INSERT INTO panes (id, surface_id, type, created_at, updated_at)
      VALUES (${id}, ${surface}, 'demo', 1, 1)
    `.execute(db);
  }
  return db;
}

async function nodesOf(db: Db, surfaceId: string): Promise<StoredNode[]> {
  const rows = await sql<StoredNode>`
    SELECT * FROM surface_nodes WHERE surface_id = ${surfaceId} ORDER BY position
  `.execute(db);
  return rows.rows;
}

async function treeOf(db: Db, surfaceId: string): Promise<LayoutNode | null> {
  return assembleTree(await nodesOf(db, surfaceId));
}

async function layoutErrors(db: Db) {
  const rows = await sql<{ id: string; layout_error: string | null }>`
    SELECT id, layout_error FROM surfaces ORDER BY id
  `.execute(db);
  return Object.fromEntries(rows.rows.map((row) => [row.id, row.layout_error]));
}

async function owners(db: Db) {
  const rows = await sql<{ id: string; surface_id: string }>`
    SELECT id, surface_id FROM panes ORDER BY id
  `.execute(db);
  return Object.fromEntries(rows.rows.map((row) => [row.id, row.surface_id]));
}

describe("0018 surface rows migration", () => {
  test("converts a stack with its active tab, header and tab titles", async () => {
    const root = {
      type: "stack",
      tabs: [{ pane: "a" }, { pane: "b", title: "Second" }, { pane: "c" }],
      active: "b",
      header: "left",
    };
    const db = await setup({ surfaces: { w_1: root }, panes: { a: "w_1", b: "w_1", c: "w_1" } });
    await Migration0018.up(db);
    expect(await treeOf(db, "w_1")).toEqual(root as LayoutNode);
    await db.destroy();
  });

  test("converts nested splits in both directions, keeping child order", async () => {
    const root = {
      type: "split",
      dir: "horizontal",
      children: [
        stack("a", "a"),
        {
          type: "split",
          dir: "vertical",
          children: [stack("b", "b"), stack("c", "c"), stack("d", "d")],
        },
        stack("e", "e"),
      ],
    };
    const db = await setup({
      surfaces: { w_1: root },
      panes: { a: "w_1", b: "w_1", c: "w_1", d: "w_1", e: "w_1" },
    });
    await Migration0018.up(db);
    expect(await treeOf(db, "w_1")).toEqual(root as LayoutNode);
    await db.destroy();
  });

  test("converts layout tabs, their ids and titles, nested to any depth", async () => {
    const inner = {
      type: "split",
      dir: "vertical",
      children: [
        stack("b", "b", "c"),
        {
          type: "stack",
          tabs: [{ id: "tabs_deep", layout: stack("d", "d", "e"), title: "Deep" }],
          active: "tabs_deep",
        },
      ],
    };
    const root = {
      type: "stack",
      tabs: [{ pane: "a" }, { id: "tabs_outer", layout: inner }],
      active: "tabs_outer",
      header: "bottom",
    };
    const db = await setup({
      surfaces: { w_1: root },
      panes: { a: "w_1", b: "w_1", c: "w_1", d: "w_1", e: "w_1" },
    });
    await Migration0018.up(db);
    expect(await treeOf(db, "w_1")).toEqual(root as LayoutNode);
    const [layoutTab] = (await nodesOf(db, "w_1")).filter((row) => row.id === "tabs_outer");
    expect(layoutTab).toMatchObject({ kind: "layout-tab", title: null, pane_id: null });
    await db.destroy();
  });

  test("converts dock sides and floats like workspaces", async () => {
    const db = await setup({
      surfaces: { "dock:left": stack("x", "x", "y"), f_1: stack("z", "z"), w_1: null },
      kinds: { "dock:left": "dock", f_1: "float" },
      panes: { x: "dock:left", y: "dock:left", z: "f_1" },
    });
    await Migration0018.up(db);
    expect(await treeOf(db, "dock:left")).toEqual(stack("x", "x", "y") as LayoutNode);
    expect(await treeOf(db, "f_1")).toEqual(stack("z", "z") as LayoutNode);
    expect(await nodesOf(db, "w_1")).toEqual([]);
    await db.destroy();
  });

  test("a surface with no tree gets no rows and the column is gone", async () => {
    const db = await setup({ surfaces: { w_1: null }, panes: { a: "w_1" } });
    await Migration0018.up(db);
    expect(await nodesOf(db, "w_1")).toEqual([]);
    expect(await layoutErrors(db)).toEqual({ w_1: null });
    const columns = await sql<{ name: string }>`PRAGMA table_info(surfaces)`.execute(db);
    expect(columns.rows.map((column) => column.name)).not.toContain("root");
    await db.destroy();
  });

  describe("a root that is corrupt", () => {
    const nested = (depth: number): unknown => {
      let node: unknown = stack("d0", "d0");
      for (let level = 1; level <= depth; level += 1) {
        node = {
          type: "split",
          dir: "horizontal",
          children: [node, stack(`d${level}`, `d${level}`)],
        };
      }
      return node;
    };
    const nestedPanes = (depth: number): Record<string, string> =>
      Object.fromEntries(Array.from({ length: depth + 1 }, (_, level) => [`d${level}`, "w_1"]));
    const corrupt: [string, unknown, RegExp][] = [
      ["not JSON", "{not json", /JSON/],
      ["not an object", "[1, 2]", /not an object/],
      ["an unknown node", { type: "grid" }, /neither a split nor a stack/],
      ["a split with no direction", { type: "split", children: [stack("a", "a")] }, /no direction/],
      [
        "a split with no children",
        { type: "split", dir: "horizontal", children: [] },
        /no children/,
      ],
      ["a stack with no tabs", { type: "stack", tabs: [], active: "a" }, /no tabs/],
      ["a stack showing a tab it does not hold", stack("ghost", "a"), /active tab is not its tab/],
      ["a stack with an unknown header", { ...stack("a", "a"), header: "middle" }, /not an edge/],
      [
        "a tab with an empty title",
        { type: "stack", tabs: [{ pane: "a", title: "" }], active: "a" },
        /title is empty/,
      ],
      [
        "a tab that is neither a pane nor a layout",
        { type: "stack", tabs: [{}], active: "a" },
        /names no pane/,
      ],
      [
        "a pane held twice",
        { type: "split", dir: "vertical", children: [stack("a", "a"), stack("a", "a")] },
        /held more than once/,
      ],
      ["a tree nested deeper than the layout allows", nested(13), /too deeply nested/],
    ];

    for (const [name, root, reason] of corrupt) {
      test(`${name} gets no rows, the reason on its surface, a log line, and keeps its pane`, async () => {
        const db = await setup({
          surfaces: { w_1: root, w_2: stack("c", "c") },
          panes: { a: "w_1", c: "w_2", ...nestedPanes(13) },
        });
        const logged: LogEntry[] = [];
        const off = addLogSink((entry) => logged.push(entry));
        await Migration0018.up(db);
        off();
        expect(await nodesOf(db, "w_1")).toEqual([]);
        expect(await layoutErrors(db)).toEqual({ w_1: expect.stringMatching(reason), w_2: null });
        expect(await owners(db)).toEqual({ a: "w_1", c: "w_2", ...nestedPanes(13) });
        expect(
          logged.some((entry) => entry.level === "error" && entry.message.includes("w_1")),
        ).toBe(true);
        expect(await treeOf(db, "w_2")).toEqual(stack("c", "c") as LayoutNode);
        await db.destroy();
      });
    }

    test("a tree nested exactly as deep as the layout allows converts", async () => {
      const db = await setup({ surfaces: { w_1: nested(12) }, panes: nestedPanes(12) });
      await Migration0018.up(db);
      expect(await layoutErrors(db)).toEqual({ w_1: null });
      expect(await nodesOf(db, "w_1")).not.toEqual([]);
      await db.destroy();
    });
  });

  test("a pane whose tab is missing from its tree stays a pane with no tab row", async () => {
    const db = await setup({
      surfaces: { w_1: stack("a", "a") },
      panes: { a: "w_1", lost: "w_1" },
    });
    await Migration0018.up(db);
    expect(await treeOf(db, "w_1")).toEqual(stack("a", "a") as LayoutNode);
    expect(await owners(db)).toEqual({ a: "w_1", lost: "w_1" });
    const tabs = await sql<{
      pane_id: string;
    }>`SELECT pane_id FROM surface_nodes WHERE pane_id IS NOT NULL`.execute(db);
    expect(tabs.rows.map((row) => row.pane_id)).toEqual(["a"]);
    await db.destroy();
  });

  test("a tab naming a pane that does not exist is dropped, and what it empties goes with it", async () => {
    const root = {
      type: "split",
      dir: "horizontal",
      children: [
        { type: "stack", tabs: [{ pane: "ghost" }, { pane: "a" }], active: "ghost" },
        stack("ghost2", "ghost2"),
        {
          type: "stack",
          tabs: [{ id: "tabs_x", layout: stack("ghost3", "ghost3") }, { pane: "b" }],
          active: "tabs_x",
        },
      ],
    };
    const db = await setup({ surfaces: { w_1: root }, panes: { a: "w_1", b: "w_1" } });
    await Migration0018.up(db);
    expect(await treeOf(db, "w_1")).toEqual({
      type: "split",
      dir: "horizontal",
      children: [stack("a", "a"), stack("b", "b")],
    } as LayoutNode);
    await db.destroy();
  });

  test("a tree whose every tab is dropped gets no rows and is not an error", async () => {
    const db = await setup({ surfaces: { w_1: stack("ghost", "ghost") }, panes: { a: "w_1" } });
    await Migration0018.up(db);
    expect(await nodesOf(db, "w_1")).toEqual([]);
    expect(await layoutErrors(db)).toEqual({ w_1: null });
    await db.destroy();
  });

  test("a tab naming a pane another surface owns is dropped", async () => {
    const db = await setup({
      surfaces: { w_1: stack("a", "a", "b"), w_2: stack("b", "b") },
      panes: { a: "w_1", b: "w_2" },
    });
    await Migration0018.up(db);
    expect(await treeOf(db, "w_1")).toEqual(stack("a", "a") as LayoutNode);
    expect(await treeOf(db, "w_2")).toEqual(stack("b", "b") as LayoutNode);
    await db.destroy();
  });

  test("a layout tab id held by two surfaces makes the second corrupt", async () => {
    const tabbed = (pane: string) => ({
      type: "stack",
      tabs: [{ id: "tabs_same", layout: stack(pane, pane) }],
      active: "tabs_same",
    });
    const db = await setup({
      surfaces: { w_1: tabbed("a"), w_2: tabbed("b") },
      panes: { a: "w_1", b: "w_2" },
    });
    await Migration0018.up(db);
    expect(await nodesOf(db, "w_1")).not.toEqual([]);
    expect(await nodesOf(db, "w_2")).toEqual([]);
    expect(await layoutErrors(db)).toEqual({ w_1: null, w_2: expect.stringMatching(/tabs_same/) });
    await db.destroy();
  });

  test("keeps every pane column, the opener included, and turns foreign keys back on", async () => {
    const db = await setup({ surfaces: { w_1: stack("a", "a") }, panes: { a: "w_1", b: "w_1" } });
    await sql`UPDATE panes SET opened_by = 'a', title = 'T', config = '{"k":1}', sort = 7 WHERE id = 'b'`.execute(
      db,
    );
    await Migration0018.up(db);
    const row = await sql<{ opened_by: string; title: string; config: string; sort: number }>`
      SELECT opened_by, title, config, sort FROM panes WHERE id = 'b'
    `.execute(db);
    expect(row.rows[0]).toEqual({ opened_by: "a", title: "T", config: '{"k":1}', sort: 7 });
    const pragma = await sql<{ foreign_keys: number }>`PRAGMA foreign_keys`.execute(db);
    expect(pragma.rows[0]?.foreign_keys).toBe(1);
    await db.destroy();
  });

  test("leaves foreign keys off when they were off before it ran", async () => {
    const db = await setup({ surfaces: { w_1: stack("a", "a") }, panes: { a: "w_1" } });
    await sql`PRAGMA foreign_keys = OFF`.execute(db);
    await Migration0018.up(db);
    const pragma = await sql<{ foreign_keys: number }>`PRAGMA foreign_keys`.execute(db);
    expect(pragma.rows[0]?.foreign_keys).toBe(0);
    await db.destroy();
  });

  test("is not stopped by a reference broken in a table it does not rewrite", async () => {
    const db = await setup({ surfaces: { w_1: stack("a", "a") }, panes: { a: "w_1" } });
    await sql`CREATE TABLE legacy_note (id TEXT PRIMARY KEY, surface_id TEXT REFERENCES surfaces (id))`.execute(
      db,
    );
    await sql`PRAGMA foreign_keys = OFF`.execute(db);
    await sql`INSERT INTO legacy_note (id, surface_id) VALUES ('n', 'gone')`.execute(db);
    await sql`PRAGMA foreign_keys = ON`.execute(db);
    await Migration0018.up(db);
    expect(await treeOf(db, "w_1")).toEqual(stack("a", "a") as LayoutNode);
    await db.destroy();
  });

  test("adds an index on the surface of a row", async () => {
    const db = await setup({ surfaces: { w_1: stack("a", "a") }, panes: { a: "w_1" } });
    await Migration0018.up(db);
    const plan = await sql<{ detail: string }>`
      EXPLAIN QUERY PLAN SELECT * FROM surface_nodes WHERE surface_id = 'w_1'
    `.execute(db);
    expect(plan.rows.map((row) => row.detail).join(" ")).toMatch(/USING (COVERING )?INDEX/);
    await db.destroy();
  });

  test("leaves a database where the keys hold: a tab cannot sit on another surface than its pane", async () => {
    const db = await setup({ surfaces: { w_1: stack("a", "a"), w_2: null }, panes: { a: "w_1" } });
    await Migration0018.up(db);
    await expect(
      db.transaction().execute(async (trx) => {
        await sql`DELETE FROM surface_nodes WHERE surface_id = 'w_1'`.execute(trx);
        await sql`
          INSERT INTO surface_nodes (id, surface_id, parent_id, position, kind, active_id)
          VALUES ('n_s', 'w_2', NULL, 0, 'stack', 'a')
        `.execute(trx);
        await sql`
          INSERT INTO surface_nodes (id, surface_id, parent_id, position, kind, pane_id)
          VALUES ('a', 'w_2', 'n_s', 0, 'pane-tab', 'a')
        `.execute(trx);
      }),
    ).rejects.toThrow(/FOREIGN KEY/);
    await db.destroy();
  });
});
