import { describe, expect, test } from "bun:test";
import { sql } from "kysely";
import { type Migration, migrate, openDatabase } from "./index.ts";

const create = (table: string): Migration => ({
  async up(db) {
    await db.schema.createTable(table).addColumn("id", "text").execute();
  },
});

async function tables(db: ReturnType<typeof openDatabase>): Promise<string[]> {
  const rows = await sql<{
    name: string;
  }>`select name from sqlite_master where type = 'table'`.execute(db);
  return rows.rows
    .map((row) => row.name)
    .filter((name) => !name.startsWith("kysely_") && !name.startsWith("sqlite_"));
}

describe("migrate", () => {
  test("applies migrations in name order on a fresh database", async () => {
    const db = openDatabase(":memory:");
    await migrate(db, { "0001_a": create("a"), "0002_b": create("b") });
    expect((await tables(db)).sort()).toEqual(["a", "b"]);
    await db.destroy();
  });

  test("a migration that sorts before one already applied still runs", async () => {
    const db = openDatabase(":memory:");
    await migrate(db, { "0001_a": create("a"), "0003_c": create("c") });
    await migrate(db, { "0001_a": create("a"), "0002_b": create("b"), "0003_c": create("c") });
    expect((await tables(db)).sort()).toEqual(["a", "b", "c"]);
    await db.destroy();
  });

  test("running the same set again does nothing", async () => {
    const db = openDatabase(":memory:");
    const set = { "0001_a": create("a"), "0002_b": create("b") };
    await migrate(db, set);
    expect(await migrate(db, set)).toEqual([]);
    await db.destroy();
  });
});
