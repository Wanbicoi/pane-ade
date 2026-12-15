import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Migration, migrate, openDatabase } from "@pane-ade/db";
import { sql } from "kysely";
import { MIGRATIONS } from "./index.ts";

const OLDEST = "0001_settings_workspaces";
const RESEED = "0010_reseed_empty_dock";

let dir: string;
let path: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pane-ade-upgrade-"));
  path = join(dir, "pane-ade.db");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function migration(key: string): Migration {
  const found = MIGRATIONS[key];
  if (!found) throw new Error(`the composed set has no migration "${key}"`);
  return found;
}

function before(key: string): Record<string, Migration> {
  return Object.fromEntries(
    Object.keys(MIGRATIONS)
      .filter((name) => name < key)
      .sort()
      .map((name) => [name, migration(name)]),
  );
}

function pendingAfter(key: string): string[] {
  return Object.keys(MIGRATIONS)
    .filter((name) => name > key)
    .sort();
}

function pendingFrom(key: string): string[] {
  return Object.keys(MIGRATIONS)
    .filter((name) => name >= key)
    .sort();
}

describe("upgrading an existing database", () => {
  test("the oldest schema upgrades through the whole composed set", async () => {
    // The oldest schema in the composed set: only the first migration has run.
    const old = openDatabase(path);
    await migrate(old, before("0002_layout"));
    await old
      .insertInto("settings")
      .values({ key: "activeWorkspaceId", value: '"ws_old"' })
      .execute();
    await old
      .insertInto("workspaces")
      .values({ id: "ws_old", name: "old", path: "/old", created_at: 1, updated_at: 1 })
      .execute();
    await old.destroy();

    const db = openDatabase(path);
    try {
      const results = await migrate(db, MIGRATIONS);
      expect(results.map((result) => result.migrationName).sort()).toEqual(pendingAfter(OLDEST));
      expect(results.every((result) => result.status === "Success")).toBe(true);

      const workspace = await db
        .selectFrom("workspaces")
        .selectAll()
        .where("id", "=", "ws_old")
        .executeTakeFirstOrThrow();
      expect(workspace.path).toBe("/old");
      const setting = await db
        .selectFrom("settings")
        .select("value")
        .where("key", "=", "activeWorkspaceId")
        .executeTakeFirstOrThrow();
      expect(setting.value).toBe('"ws_old"');

      await db.selectFrom("panes").select(["opened_by", "sort"]).execute();
      await db.selectFrom("surface_nodes").select("kind").execute();
      await db.selectFrom("feature_kv").select("value").execute();

      expect(await migrate(db, MIGRATIONS)).toEqual([]);
    } finally {
      await db.destroy();
    }
  });

  test("a schema from before the dock reseed applies it with the rest of the set", async () => {
    const old = openDatabase(path);
    await migrate(old, before(RESEED));
    await old
      .insertInto("workspaces")
      .values({ id: "w_1", name: "repo", path: "/repo", created_at: 1, updated_at: 1 })
      .execute();
    // The schema of that era still names a workspace in `panes` and holds a `dock` table.
    const dock = JSON.stringify({
      sides: [
        { side: "top", stack: null },
        { side: "left", stack: null },
      ],
    });
    await sql`
      INSERT INTO panes (id, workspace_id, type, config, sort, floating, created_at, updated_at)
      VALUES ('p_1', 'w_1', 'demo', '{}', 0, 0, 1, 1)
    `.execute(old);
    await sql`INSERT INTO dock (id, root) VALUES ('dock', ${dock})`.execute(old);
    await old.destroy();

    const db = openDatabase(path);
    try {
      const results = await migrate(db, MIGRATIONS);
      expect(results.map((result) => result.migrationName).sort()).toEqual(pendingFrom(RESEED));

      // NOTE: The empty dock record is dropped so the next start seeds it from config.
      const surfaces = await db.selectFrom("surfaces").select(["id", "kind"]).execute();
      expect(surfaces).toEqual([{ id: "w_1", kind: "workspace" }]);
      const panes = await db.selectFrom("panes").select(["id", "surface_id"]).execute();
      expect(panes).toEqual([{ id: "p_1", surface_id: "w_1" }]);
    } finally {
      await db.destroy();
    }
  });

  test("a layout stored as JSON before surface rows becomes rows that keep every pane in place", async () => {
    const ROWS = "0018_surface_rows";
    const old = openDatabase(path);
    await migrate(old, before(ROWS));
    const root = {
      type: "split",
      dir: "horizontal",
      children: [
        { type: "stack", tabs: [{ pane: "p_1" }, { pane: "p_2", title: "Two" }], active: "p_2" },
        { type: "stack", tabs: [{ pane: "p_3" }], active: "p_3", header: "bottom" },
      ],
    };
    await sql`INSERT INTO surfaces (id, kind, root) VALUES ('w_1', 'workspace', ${JSON.stringify(root)})`.execute(
      old,
    );
    for (const id of ["p_1", "p_2", "p_3", "lost"]) {
      await sql`
        INSERT INTO panes (id, surface_id, type, config, sort, created_at, updated_at)
        VALUES (${id}, 'w_1', 'demo', '{}', 0, 1, 1)
      `.execute(old);
    }
    await old.destroy();

    const db = openDatabase(path);
    try {
      const results = await migrate(db, MIGRATIONS);
      expect(results.map((result) => result.migrationName).sort()).toEqual(pendingFrom(ROWS));
      const tabs = await db
        .selectFrom("surface_nodes")
        .select(["pane_id", "title"])
        .where("kind", "=", "pane-tab")
        .orderBy("pane_id")
        .execute();
      expect(tabs).toEqual([
        { pane_id: "p_1", title: null },
        { pane_id: "p_2", title: "Two" },
        { pane_id: "p_3", title: null },
      ]);
      const panes = await db.selectFrom("panes").select("id").orderBy("id").execute();
      expect(panes.map((pane) => pane.id)).toEqual(["lost", "p_1", "p_2", "p_3"]);
    } finally {
      await db.destroy();
    }
  });

  test("a floating pane of the schema before float surfaces ends up alone in a float of its own", async () => {
    const FLOATS = "0017_float_surfaces";
    const old = openDatabase(path);
    await migrate(old, before(FLOATS));
    await sql`INSERT INTO surfaces (id, kind) VALUES ('w_1', 'workspace')`.execute(old);
    await sql`
      INSERT INTO panes (id, surface_id, type, config, sort, floating, created_at, updated_at)
      VALUES ('p_1', 'w_1', 'demo', '{}', 0, 1, 1, 1)
    `.execute(old);
    await old.destroy();

    const db = openDatabase(path);
    try {
      const results = await migrate(db, MIGRATIONS);
      expect(results.map((result) => result.migrationName).sort()).toEqual(pendingFrom(FLOATS));
      const panes = await db.selectFrom("panes").select(["id", "surface_id"]).execute();
      expect(panes).toEqual([{ id: "p_1", surface_id: "f_p_1" }]);
      const float = await db
        .selectFrom("surfaces")
        .select(["kind", "z"])
        .where("id", "=", "f_p_1")
        .executeTakeFirst();
      expect(float).toEqual({ kind: "float", z: 1 });
    } finally {
      await db.destroy();
    }
  });
});
