import { describe, expect, test } from "bun:test";
import { sql } from "kysely";
import { openLegacyDatabase } from "../test-support.ts";
import { Migration0017 } from "./0017_float_surfaces.ts";

async function setup(panes: { id: string; surface: string; floating: number; sort?: number }[]) {
  const db = openLegacyDatabase();
  await db.schema
    .createTable("surfaces")
    .addColumn("id", "text", (col) => col.primaryKey())
    .addColumn("kind", "text", (col) => col.notNull())
    .addColumn("side", "text")
    .addColumn("size", "integer")
    .addColumn("collapsed", "integer")
    .addColumn("ord", "integer")
    .addColumn("root", "text")
    .execute();
  await db.schema
    .createTable("panes")
    .addColumn("id", "text", (col) => col.primaryKey())
    .addColumn("surface_id", "text", (col) =>
      col.notNull().references("surfaces.id").onDelete("cascade"),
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
  const root = JSON.stringify({ type: "stack", tabs: [{ pane: "tiled" }], active: "tiled" });
  await sql`INSERT INTO surfaces (id, kind, root) VALUES ('w_1', 'workspace', ${root})`.execute(db);
  for (const pane of panes) {
    await sql`
      INSERT INTO panes (id, surface_id, type, sort, created_at, updated_at, floating)
      VALUES (${pane.id}, ${pane.surface}, 'demo', ${pane.sort ?? 0}, 1, 1, ${pane.floating})
    `.execute(db);
  }
  return db;
}

describe("0017 float surfaces migration", () => {
  test("every floating pane becomes the only tab of its own float, cascaded and stacked in order", async () => {
    const db = await setup([
      { id: "tiled", surface: "w_1", floating: 0 },
      { id: "a", surface: "w_1", floating: 1, sort: 1 },
      { id: "b", surface: "w_1", floating: 1, sort: 2 },
    ]);
    await Migration0017.up(db);
    const floats = await sql<{
      id: string;
      root: string;
      dx: number;
      dy: number;
      width: number;
      height: number;
      z: number;
    }>`SELECT id, root, dx, dy, width, height, z FROM surfaces WHERE kind = 'float' ORDER BY z`.execute(
      db,
    );
    expect(floats.rows.map((row) => ({ ...row, root: JSON.parse(row.root) }))).toEqual([
      {
        id: "f_a",
        root: { type: "stack", tabs: [{ pane: "a" }], active: "a" },
        dx: 0,
        dy: 0,
        width: 560,
        height: 360,
        z: 1,
      },
      {
        id: "f_b",
        root: { type: "stack", tabs: [{ pane: "b" }], active: "b" },
        dx: 24,
        dy: 24,
        width: 560,
        height: 360,
        z: 2,
      },
    ]);
    const owners = await sql<{ id: string; surface_id: string }>`
      SELECT id, surface_id FROM panes ORDER BY id
    `.execute(db);
    expect(owners.rows).toEqual([
      { id: "a", surface_id: "f_a" },
      { id: "b", surface_id: "f_b" },
      { id: "tiled", surface_id: "w_1" },
    ]);
    await db.destroy();
  });

  test("drops the floating column and keeps the workspace surface as it was", async () => {
    const db = await setup([{ id: "tiled", surface: "w_1", floating: 0 }]);
    await Migration0017.up(db);
    const columns = await sql<{ name: string }>`PRAGMA table_info(panes)`.execute(db);
    expect(columns.rows.map((column) => column.name)).not.toContain("floating");
    const surfaces = await sql<{ id: string; kind: string; dx: number | null }>`
      SELECT id, kind, dx FROM surfaces
    `.execute(db);
    expect(surfaces.rows).toEqual([{ id: "w_1", kind: "workspace", dx: null }]);
    await db.destroy();
  });
});
