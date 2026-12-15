import { describe, expect, test } from "bun:test";
import type { LayoutNode } from "@pane-ade/core";
import { sql } from "kysely";
import { assembleTree, type StoredNode } from "../surface-nodes.ts";
import { openLegacyDatabase } from "../test-support.ts";
import { Migration0018 } from "./0018_surface_rows.ts";
import { Migration0019 } from "./0019_split_groups.ts";

// A database holding rows as migration 0018 stored them, from the legacy JSON tree
async function setup(root: unknown, panes: string[]) {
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
  await sql`
    INSERT INTO surfaces (id, kind, root) VALUES ('w_1', 'workspace', ${JSON.stringify(root)})
  `.execute(db);
  for (const id of panes) {
    await sql`
      INSERT INTO panes (id, surface_id, type, created_at, updated_at) VALUES (${id}, 'w_1', 'demo', 1, 1)
    `.execute(db);
  }
  await Migration0018.up(db);
  return db;
}

async function treeOf(db: Awaited<ReturnType<typeof setup>>): Promise<LayoutNode | null> {
  const rows = await sql<StoredNode>`SELECT * FROM surface_nodes ORDER BY position`.execute(db);
  return assembleTree(rows.rows);
}

const stack = (id: string) => ({ type: "stack", tabs: [{ pane: id }], active: id });
const group = (layout: unknown) => ({
  type: "stack",
  tabs: [{ id: expect.any(String), layout }],
  active: expect.any(String),
});

describe("0019 split groups migration", () => {
  test("wraps a split under a split into a stack holding one layout tab, in place", async () => {
    const inner = { type: "split", dir: "vertical", children: [stack("b"), stack("c")] };
    const db = await setup(
      { type: "split", dir: "horizontal", children: [stack("a"), inner, stack("d")] },
      ["a", "b", "c", "d"],
    );
    await Migration0019.up(db);
    expect(await treeOf(db)).toEqual({
      type: "split",
      dir: "horizontal",
      children: [stack("a"), group(inner), stack("d")],
    } as never);
    await db.destroy();
  });

  test("wraps every level of a deep nesting", async () => {
    const deepest = { type: "split", dir: "horizontal", children: [stack("c"), stack("d")] };
    const middle = { type: "split", dir: "vertical", children: [stack("b"), deepest] };
    const db = await setup({ type: "split", dir: "horizontal", children: [stack("a"), middle] }, [
      "a",
      "b",
      "c",
      "d",
    ]);
    await Migration0019.up(db);
    expect(await treeOf(db)).toEqual({
      type: "split",
      dir: "horizontal",
      children: [
        stack("a"),
        group({ type: "split", dir: "vertical", children: [stack("b"), group(deepest)] }),
      ],
    } as never);
    await db.destroy();
  });

  test("leaves a tree with no split in a split as it was", async () => {
    const root = { type: "split", dir: "horizontal", children: [stack("a"), stack("b")] };
    const db = await setup(root, ["a", "b"]);
    await Migration0019.up(db);
    expect(await treeOf(db)).toEqual(root as never);
    await db.destroy();
  });

  test("a surface root split and the split inside a layout tab stay unwrapped", async () => {
    const root = {
      type: "stack",
      tabs: [
        {
          id: "tabs_1",
          layout: { type: "split", dir: "horizontal", children: [stack("a"), stack("b")] },
        },
      ],
      active: "tabs_1",
    };
    const db = await setup(root, ["a", "b"]);
    await Migration0019.up(db);
    expect(await treeOf(db)).toEqual(root as never);
    await db.destroy();
  });
});
