import { describe, expect, test } from "bun:test";
import { openDatabase } from "@pane-ade/db";
import { sql } from "kysely";
import { Migration0012 } from "./0012_mobile_views.ts";

async function setup() {
  const db = openDatabase(":memory:");
  await db.schema
    .createTable("workspaces")
    .addColumn("id", "text", (col) => col.primaryKey())
    .execute();
  await db.schema
    .createTable("panes")
    .addColumn("id", "text", (col) => col.primaryKey())
    .addColumn("workspace_id", "text", (col) =>
      col.notNull().references("workspaces.id").onDelete("cascade"),
    )
    .execute();
  // Raw SQL: the typed tables want every column, and this test builds only the two it reads.
  await sql`insert into workspaces (id) values ('w1'), ('mobile')`.execute(db);
  await sql`insert into panes (id, workspace_id) values ('p1', 'w1'), ('m1', 'mobile')`.execute(db);
  return db;
}

describe("0012 mobile views", () => {
  test("drops the old mobile scope with its panes and keeps every workspace's", async () => {
    const db = await setup();
    await Migration0012.up(db);
    expect((await db.selectFrom("workspaces").select("id").execute()).map((row) => row.id)).toEqual(
      ["w1"],
    );
    expect((await db.selectFrom("panes").select("id").execute()).map((row) => row.id)).toEqual([
      "p1",
    ]);
    await db.destroy();
  });

  test("gives each workspace room for a view, and removes it with the workspace", async () => {
    const db = await setup();
    await Migration0012.up(db);
    await db.insertInto("mobile_views").values({ workspace_id: "w1", view: "{}" }).execute();
    await db.deleteFrom("workspaces").where("id", "=", "w1").execute();
    expect(await db.selectFrom("mobile_views").select("workspace_id").execute()).toEqual([]);
    await db.destroy();
  });
});
