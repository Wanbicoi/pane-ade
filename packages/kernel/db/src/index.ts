import { Database as BunDatabase } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { Kysely, type Migration, type MigrationResult, Migrator } from "kysely";
import { BunSqliteDialect } from "kysely-bun-sqlite";
import { encodeJson } from "./json.ts";
import type {
  PaneAdeDatabase,
  PaneAdeExecutor,
  PaneAdeSchema,
  PaneAdeTransaction,
} from "./schema.ts";

export type { Migration } from "kysely";
export type { WorkspaceOperation, WorkspaceOperationRunner } from "./operations.ts";
export { createPaneStore } from "./pane-store.ts";
export type { PaneAdeDatabase, PaneAdeExecutor, PaneAdeTransaction } from "./schema.ts";

// kysely-bun-sqlite prepares a statement per query and never finalizes it, so the file stayed locked
// on Windows after close. A cached query is finalized by close.
class CachingDatabase extends BunDatabase {
  override prepare = this.query;
}

// @unit db.open-database Open the SQLite database
export function openDatabase(path: string): PaneAdeDatabase {
  return openPaneDatabase<PaneAdeSchema>(path);
}

// @unit db.open-pane-database Open a SQLite file under the caller's schema type
// The main database and a pane's own file share the pragmas; the schema type
// is the caller's, so a pane never sees the kernel's tables through its handle.
export function openPaneDatabase<Schema>(path: string): Kysely<Schema> {
  // Bun on Windows throws EEXIST for a recursive mkdir of ".", the directory of ":memory:".
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const sqlite = new CachingDatabase(path);
  sqlite.run("PRAGMA journal_mode = WAL;");
  sqlite.run("PRAGMA foreign_keys = ON;");
  return new Kysely<Schema>({ dialect: new BunSqliteDialect({ database: sqlite }) });
}

// @unit db.open-readonly-database Open an existing SQLite file for reading only
// SQLite refuses every write on the connection, so a reader cannot change the
// file by mistake. It fails when the file does not exist.
export function openReadonlyDatabase<Schema>(path: string): Kysely<Schema> {
  const sqlite = new CachingDatabase(path, { readonly: true });
  return new Kysely<Schema>({ dialect: new BunSqliteDialect({ database: sqlite }) });
}

// @unit db.migrate Run pending migrations
// Unordered migrations are allowed: panes ship migrations
// independently, so a new one may sort before one a database already ran
// (a workspace migration numbered 0002 arriving after 0007). Without this the
// migrator refuses to start such a database. Each migration must therefore stand
// on its own and not assume what runs before it.
export async function migrate<Schema>(
  db: Kysely<Schema>,
  migrations: Record<string, Migration>,
): Promise<MigrationResult[]> {
  const migrator = new Migrator({
    db,
    allowUnorderedMigrations: true,
    provider: {
      async getMigrations() {
        return migrations;
      },
    },
  });
  const { error, results } = await migrator.migrateToLatest();
  if (error) throw error;
  return results ?? [];
}

// @unit db.with-transaction Run a task in one database transaction
// Kysely rolls back when the task throws, so a failed task leaves the
// database exactly as it was. Workspace writes go through `WorkspaceOperations`
// instead; this is for tests and the few call sites that are not scoped to a
// workspace.
export function withTransaction<T>(
  db: PaneAdeDatabase,
  task: (trx: PaneAdeTransaction) => Promise<T>,
): Promise<T> {
  return db.transaction().execute(task);
}

// @unit db.get-setting Read a JSON setting
export async function getSetting<T>(ex: PaneAdeExecutor, key: string, fallback: T): Promise<T> {
  const row = await ex
    .selectFrom("settings")
    .select("value")
    .where("key", "=", key)
    .executeTakeFirst();
  if (!row) return fallback;
  try {
    // rules: TS-04 exception — a setting has no schema at the db layer, so the
    // caller's type is the only contract; remove when `getSetting` takes a parser.
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

// @unit db.set-setting Write a JSON setting
export async function setSetting(ex: PaneAdeExecutor, key: string, value: unknown): Promise<void> {
  const encoded = encodeJson(value, `setting "${key}"`);
  await ex
    .insertInto("settings")
    .values({ key, value: encoded })
    .onConflict((oc) => oc.column("key").doUpdateSet({ value: encoded }))
    .execute();
}
