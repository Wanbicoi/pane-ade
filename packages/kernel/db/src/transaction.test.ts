import { describe, expect, test } from "bun:test";
import { openDatabase, withTransaction } from "@pane-ade/db";

async function setup() {
  const db = openDatabase(":memory:");
  await db.schema
    .createTable("settings")
    .addColumn("key", "text", (col) => col.primaryKey())
    .addColumn("value", "text", (col) => col.notNull())
    .execute();
  return db;
}

describe("withTransaction", () => {
  test("commits the writes and returns the task result", async () => {
    const db = await setup();
    try {
      const result = await withTransaction(db, async (trx) => {
        await trx.insertInto("settings").values({ key: "k", value: '"v"' }).execute();
        return 42;
      });
      expect(result).toBe(42);
      const row = await db.selectFrom("settings").select("value").executeTakeFirst();
      expect(row?.value).toBe('"v"');
    } finally {
      await db.destroy();
    }
  });

  test("rolls every statement back when the task throws", async () => {
    const db = await setup();
    try {
      await expect(
        withTransaction(db, async (trx) => {
          await trx.insertInto("settings").values({ key: "first", value: "1" }).execute();
          await trx.insertInto("settings").values({ key: "second", value: "2" }).execute();
          throw new Error("injected");
        }),
      ).rejects.toThrow("injected");
      expect(await db.selectFrom("settings").selectAll().execute()).toEqual([]);
    } finally {
      await db.destroy();
    }
  });

  test("propagates a failed statement and keeps the earlier rows", async () => {
    const db = await setup();
    try {
      await db.insertInto("settings").values({ key: "kept", value: "1" }).execute();
      await expect(
        withTransaction(db, async (trx) => {
          await trx.insertInto("settings").values({ key: "fresh", value: "2" }).execute();
          await trx.insertInto("settings").values({ key: "kept", value: "3" }).execute();
        }),
      ).rejects.toThrow();
      const rows = await db.selectFrom("settings").select("key").orderBy("key").execute();
      expect(rows.map((row) => row.key)).toEqual(["kept"]);
    } finally {
      await db.destroy();
    }
  });
});
