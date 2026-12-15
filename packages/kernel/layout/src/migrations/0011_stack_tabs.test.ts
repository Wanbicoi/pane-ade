import { describe, expect, test } from "bun:test";
import { openLegacyDatabase } from "../test-support.ts";
import { Migration0011 } from "./0011_stack_tabs.ts";

async function setup(layout: unknown, dock: unknown) {
  const db = openLegacyDatabase();
  await db.schema
    .createTable("layout")
    .addColumn("workspace_id", "text", (col) => col.primaryKey())
    .addColumn("root", "text", (col) => col.notNull())
    .execute();
  await db.schema
    .createTable("dock")
    .addColumn("id", "text", (col) => col.primaryKey())
    .addColumn("root", "text", (col) => col.notNull())
    .execute();
  await db
    .insertInto("layout")
    .values({ workspace_id: "w_1", root: JSON.stringify(layout) })
    .execute();
  await db
    .insertInto("dock")
    .values({ id: "dock", root: JSON.stringify(dock) })
    .execute();
  return db;
}

async function read(db: Awaited<ReturnType<typeof setup>>) {
  const layout = await db.selectFrom("layout").select("root").executeTakeFirstOrThrow();
  const dock = await db.selectFrom("dock").select("root").executeTakeFirstOrThrow();
  return { layout: JSON.parse(layout.root), dock: JSON.parse(dock.root) };
}

const oldStack = (ids: string[], active: string) => ({ type: "stack", paneIds: ids, active });
const newStack = (ids: string[], active: string) => ({
  type: "stack",
  tabs: ids.map((pane) => ({ pane })),
  active,
});

describe("0011 stack tabs migration", () => {
  test("turns each stack's pane ids into pane tabs, in layouts and in the dock", async () => {
    const db = await setup(
      {
        type: "split",
        dir: "horizontal",
        children: [oldStack(["a", "b"], "b"), { ...oldStack(["c"], "c"), header: "left" }],
      },
      {
        sides: [
          { side: "top", root: oldStack(["bar"], "bar"), size: 40 },
          { side: "left", root: null },
        ],
      },
    );
    await Migration0011.up(db);
    expect(await read(db)).toEqual({
      layout: {
        type: "split",
        dir: "horizontal",
        children: [newStack(["a", "b"], "b"), { ...newStack(["c"], "c"), header: "left" }],
      },
      dock: {
        sides: [
          { side: "top", root: newStack(["bar"], "bar"), size: 40 },
          { side: "left", root: null },
        ],
      },
    });
    await db.destroy();
  });

  test("running it twice changes nothing more", async () => {
    const db = await setup(oldStack(["a"], "a"), { sides: [] });
    await Migration0011.up(db);
    await Migration0011.up(db);
    expect((await read(db)).layout).toEqual(newStack(["a"], "a"));
    await db.destroy();
  });
});
