import { describe, expect, test } from "bun:test";
import { sql } from "kysely";
import { openLegacyDatabase } from "../test-support.ts";
import { Migration0016 } from "./0016_surfaces.ts";

const stack = (...ids: string[]) => ({
  type: "stack",
  tabs: ids.map((pane) => ({ pane })),
  active: ids[0],
});

async function setup(input: {
  layouts?: Record<string, unknown>;
  dock?: unknown;
  panes: [string, string][];
}) {
  const db = openLegacyDatabase();
  await db.schema
    .createTable("workspaces")
    .addColumn("id", "text", (col) => col.primaryKey())
    .addColumn("name", "text", (col) => col.notNull())
    .execute();
  await db.schema
    .createTable("panes")
    .addColumn("id", "text", (col) => col.primaryKey())
    .addColumn("workspace_id", "text", (col) =>
      col.notNull().references("workspaces.id").onDelete("cascade"),
    )
    .addColumn("type", "text", (col) => col.notNull())
    .addColumn("title", "text")
    .addColumn("config", "text", (col) => col.notNull().defaultTo("{}"))
    .addColumn("sort", "integer", (col) => col.notNull().defaultTo(0))
    .addColumn("created_at", "integer", (col) => col.notNull())
    .addColumn("updated_at", "integer", (col) => col.notNull())
    .addColumn("floating", "integer", (col) => col.notNull().defaultTo(0))
    .addColumn("opened_by", "text", (col) => col.references("panes.id").onDelete("set null"))
    .execute();
  await db.schema
    .createTable("layout")
    .addColumn("workspace_id", "text", (col) =>
      col.primaryKey().references("workspaces.id").onDelete("cascade"),
    )
    .addColumn("root", "text", (col) => col.notNull())
    .execute();
  await db.schema
    .createTable("dock")
    .addColumn("id", "text", (col) => col.primaryKey())
    .addColumn("root", "text", (col) => col.notNull())
    .execute();
  const workspaceIds = new Set(["w_1", "w_2"]);
  if (input.dock !== undefined) workspaceIds.add("dock");
  for (const id of workspaceIds) {
    await sql`INSERT INTO workspaces (id, name) VALUES (${id}, ${id})`.execute(db);
  }
  for (const [workspace_id, root] of Object.entries(input.layouts ?? {})) {
    await db
      .insertInto("layout")
      .values({ workspace_id, root: JSON.stringify(root) })
      .execute();
  }
  if (input.dock !== undefined) {
    await db
      .insertInto("dock")
      .values({ id: "dock", root: JSON.stringify(input.dock) })
      .execute();
  }
  for (const [id, workspace_id] of input.panes) {
    await sql`
      INSERT INTO panes (id, workspace_id, type, created_at, updated_at)
      VALUES (${id}, ${workspace_id}, 'demo', 1, 1)
    `.execute(db);
  }
  return db;
}

async function paneSurfaces(db: Awaited<ReturnType<typeof setup>>) {
  const rows = await sql<{ id: string; surface_id: string }>`
    SELECT id, surface_id FROM panes ORDER BY id
  `.execute(db);
  return Object.fromEntries(rows.rows.map((row) => [row.id, row.surface_id]));
}

async function surfaceRows(db: Awaited<ReturnType<typeof setup>>) {
  const rows = await sql<{
    id: string;
    kind: string;
    side: string | null;
    size: number | null;
    collapsed: number | null;
    ord: number | null;
    root: string | null;
  }>`SELECT id, kind, side, size, collapsed, ord, root FROM surfaces ORDER BY id`.execute(db);
  return rows.rows;
}

describe("0016 surfaces migration", () => {
  test("turns layout rows into workspace surfaces and dock sides into dock surfaces", async () => {
    const db = await setup({
      layouts: { w_1: stack("a", "b") },
      dock: {
        sides: [
          { side: "left", root: stack("d1"), size: 300, collapsed: true },
          { side: "top", root: null, collapsed: false },
        ],
      },
      panes: [
        ["a", "w_1"],
        ["b", "w_1"],
        ["c", "w_2"],
        ["d1", "dock"],
      ],
    });
    await Migration0016.up(db);
    const rows = await surfaceRows(db);
    expect(rows.map((row) => row.id)).toEqual(["dock:left", "dock:top", "w_1", "w_2"]);
    const [left, top, w1, w2] = rows;
    expect(left).toMatchObject({ kind: "dock", side: "left", size: 300, collapsed: 1, ord: 0 });
    expect(JSON.parse(left?.root ?? "null")).toEqual(stack("d1"));
    expect(top).toMatchObject({ kind: "dock", side: "top", size: null, collapsed: null, ord: 1 });
    expect(top?.root).toBeNull();
    expect(w1).toMatchObject({ kind: "workspace", side: null, ord: null });
    expect(JSON.parse(w1?.root ?? "null")).toEqual(stack("a", "b"));
    expect(w2?.root).toBeNull();
    await db.destroy();
  });

  test("a workspace pane keeps its workspace's surface and a dock pane goes to the side that holds it", async () => {
    const db = await setup({
      layouts: { w_1: stack("a") },
      dock: {
        sides: [
          { side: "top", root: stack("bar") },
          { side: "left", root: stack("t1", "t2") },
        ],
      },
      panes: [
        ["a", "w_1"],
        ["bar", "dock"],
        ["t1", "dock"],
        ["t2", "dock"],
      ],
    });
    await Migration0016.up(db);
    expect(await paneSurfaces(db)).toEqual({
      a: "w_1",
      bar: "dock:top",
      t1: "dock:left",
      t2: "dock:left",
    });
    await db.destroy();
  });

  test("a dock pane that no tree holds goes to the first side", async () => {
    const db = await setup({
      dock: {
        sides: [
          { side: "left", root: null },
          { side: "right", root: stack("x") },
        ],
      },
      panes: [
        ["x", "dock"],
        ["lost", "dock"],
      ],
    });
    await Migration0016.up(db);
    expect(await paneSurfaces(db)).toEqual({ x: "dock:right", lost: "dock:left" });
    await db.destroy();
  });

  test("drops the old tables and the reserved dock workspace row", async () => {
    const db = await setup({ dock: { sides: [{ side: "left", root: null }] }, panes: [] });
    await Migration0016.up(db);
    const tables = await sql<{ name: string }>`
      SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name
    `.execute(db);
    expect(tables.rows.map((row) => row.name)).not.toContain("layout");
    expect(tables.rows.map((row) => row.name)).not.toContain("dock");
    const workspaces = await sql<{ id: string }>`SELECT id FROM workspaces ORDER BY id`.execute(db);
    expect(workspaces.rows.map((row) => row.id)).toEqual(["w_1", "w_2"]);
    await db.destroy();
  });

  test("deleting a surface deletes its panes", async () => {
    const db = await setup({
      layouts: { w_1: stack("a") },
      panes: [
        ["a", "w_1"],
        ["c", "w_2"],
      ],
    });
    await Migration0016.up(db);
    await sql`DELETE FROM surfaces WHERE id = 'w_1'`.execute(db);
    expect(await paneSurfaces(db)).toEqual({ c: "w_2" });
    await db.destroy();
  });

  const defaultSides = ["dock:bottom", "dock:left", "dock:right", "dock:top"];

  test("a dock record with an unknown side falls back to the default sides and keeps its panes", async () => {
    const db = await setup({
      dock: { sides: [{ side: "middle", root: stack("x") }] },
      panes: [["x", "dock"]],
    });
    await Migration0016.up(db);
    const rows = await surfaceRows(db);
    expect(rows.map((row) => row.id).filter((id) => id.startsWith("dock:"))).toEqual(defaultSides);
    expect(await paneSurfaces(db)).toEqual({ x: "dock:top" });
    await db.destroy();
  });

  test("a dock record that names a side twice falls back to the default sides", async () => {
    const db = await setup({
      dock: {
        sides: [
          { side: "left", root: stack("x") },
          { side: "left", root: stack("y") },
        ],
      },
      panes: [
        ["x", "dock"],
        ["y", "dock"],
      ],
    });
    await Migration0016.up(db);
    const rows = await surfaceRows(db);
    expect(rows.map((row) => row.id).filter((id) => id.startsWith("dock:"))).toEqual(defaultSides);
    expect(Object.keys(await paneSurfaces(db))).toEqual(["x", "y"]);
    await db.destroy();
  });

  test("a dock record with a corrupt entry falls back to the default sides", async () => {
    const db = await setup({
      dock: { sides: [{ side: "left", root: null, size: "wide" }, 7] },
      panes: [["x", "dock"]],
    });
    await Migration0016.up(db);
    const rows = await surfaceRows(db);
    expect(rows.map((row) => row.id).filter((id) => id.startsWith("dock:"))).toEqual(defaultSides);
    expect(await paneSurfaces(db)).toEqual({ x: "dock:top" });
    await db.destroy();
  });

  test("keeps a pane's opener across the rebuild", async () => {
    const db = await setup({ layouts: { w_1: stack("a") }, panes: [["a", "w_1"]] });
    await sql`UPDATE panes SET opened_by = 'a'`.execute(db);
    await Migration0016.up(db);
    const row = await sql<{ opened_by: string | null }>`SELECT opened_by FROM panes`.execute(db);
    expect(row.rows[0]?.opened_by).toBe("a");
    await db.destroy();
  });
});
