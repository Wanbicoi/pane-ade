import { describe, expect, test } from "bun:test";
import { migrate, openDatabase } from "@pane-ade/db";
import { sql } from "kysely";
import { workspaceMigrations } from "./index.ts";

const BEFORE_HOST = {
  "0001_settings_workspaces": workspaceMigrations["0001_settings_workspaces"],
  "0002_workspace_parent": workspaceMigrations["0002_workspace_parent"],
  "0003_drop_workspace_parent": workspaceMigrations["0003_drop_workspace_parent"],
};

/** A database at the state before hosts, with a child row that cascades from its workspace. */
async function legacyDatabase() {
  const db = openDatabase(":memory:");
  await migrate(db, BEFORE_HOST as typeof workspaceMigrations);
  await sql`
    CREATE TABLE child (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE
    )
  `.execute(db);
  await sql`
    INSERT INTO workspaces (id, name, path, created_at, updated_at)
    VALUES ('ws_1', 'proj', '/srv/app', 1, 2)
  `.execute(db);
  await sql`INSERT INTO child (id, workspace_id) VALUES ('c_1', 'ws_1')`.execute(db);
  return db;
}

describe("0004 workspace host migration", () => {
  test("gives every existing workspace the local host and keeps its columns", async () => {
    const db = await legacyDatabase();
    await migrate(db, workspaceMigrations);
    const row = await db.selectFrom("workspaces").selectAll().executeTakeFirstOrThrow();
    expect(row).toEqual({
      id: "ws_1",
      name: "proj",
      host: "local",
      icon: "folder-open",
      path: "/srv/app",
      created_at: 1,
      updated_at: 2,
    });
    await db.destroy();
  });

  test("keeps the rows that cascade from a workspace", async () => {
    const db = await legacyDatabase();
    await migrate(db, workspaceMigrations);
    const children = await sql<{ id: string }>`SELECT id FROM child`.execute(db);
    expect(children.rows).toEqual([{ id: "c_1" }]);
    await db.destroy();
  });

  test("still cascades a removed workspace to its rows", async () => {
    const db = await legacyDatabase();
    await migrate(db, workspaceMigrations);
    await db.deleteFrom("workspaces").where("id", "=", "ws_1").execute();
    const children = await sql<{ id: string }>`SELECT id FROM child`.execute(db);
    expect(children.rows).toEqual([]);
    await db.destroy();
  });

  test("leaves foreign keys enforced afterwards", async () => {
    const db = await legacyDatabase();
    await migrate(db, workspaceMigrations);
    const state = await sql<{ foreign_keys: number }>`PRAGMA foreign_keys`.execute(db);
    expect(state.rows[0]?.foreign_keys).toBe(1);
    await db.destroy();
  });

  test("allows one path on two hosts but not twice on one host", async () => {
    const db = await legacyDatabase();
    await migrate(db, workspaceMigrations);
    await db
      .insertInto("workspaces")
      .values({
        id: "ws_2",
        name: "proj",
        host: "troy",
        path: "/srv/app",
        created_at: 3,
        updated_at: 3,
      })
      .execute();
    const duplicate = db
      .insertInto("workspaces")
      .values({
        id: "ws_3",
        name: "proj",
        host: "troy",
        path: "/srv/app",
        created_at: 4,
        updated_at: 4,
      })
      .execute();
    await expect(duplicate).rejects.toThrow();
    await db.destroy();
  });
});
