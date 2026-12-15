import { describe, expect, test } from "bun:test";
import { openLegacyDatabase } from "../test-support.ts";
import { Migration0010 } from "./0010_reseed_empty_dock.ts";

async function setup(root: unknown | null) {
  const db = openLegacyDatabase();
  await db.schema
    .createTable("dock")
    .addColumn("id", "text", (col) => col.primaryKey())
    .addColumn("root", "text", (col) => col.notNull())
    .execute();
  if (root !== null) {
    await db
      .insertInto("dock")
      .values({ id: "dock", root: JSON.stringify(root) })
      .execute();
  }
  return db;
}

const hasRecord = async (db: Awaited<ReturnType<typeof setup>>) =>
  (await db.selectFrom("dock").select("id").where("id", "=", "dock").executeTakeFirst()) !==
  undefined;

const empty = {
  sides: [
    { side: "top", stack: null },
    { side: "left", stack: null },
  ],
};

describe("0010 reseed an empty dock", () => {
  test("drops a record that holds no pane, so the next start seeds it from config", async () => {
    const db = await setup(empty);
    await Migration0010.up(db);
    expect(await hasRecord(db)).toBe(false);
    await db.destroy();
  });

  test("keeps a record that holds any pane, even with a size or a collapsed side", async () => {
    const db = await setup({
      sides: [
        { side: "top", stack: null },
        {
          side: "left",
          stack: { type: "stack", paneIds: ["p1"], active: "p1" },
          size: 300,
          collapsed: true,
        },
      ],
    });
    await Migration0010.up(db);
    expect(await hasRecord(db)).toBe(true);
    await db.destroy();
  });

  test("does nothing when the dock was never seeded, and is safe to run twice", async () => {
    const db = await setup(null);
    await Migration0010.up(db);
    await Migration0010.up(db);
    expect(await hasRecord(db)).toBe(false);
    await db.destroy();
  });

  test("an unreadable record is left alone", async () => {
    const db = await setup(null);
    await db.insertInto("dock").values({ id: "dock", root: "not json" }).execute();
    await Migration0010.up(db);
    expect(await hasRecord(db)).toBe(true);
    await db.destroy();
  });
});
