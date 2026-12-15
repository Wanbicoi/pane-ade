import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { Kysely, type Migration, Migrator } from "kysely";
import { BunSqliteDialect } from "kysely-bun-sqlite";
import { terminalSessionMigrations } from "./migrations/index.ts";
import type { TerminalDb, TerminalSchema } from "./store.ts";

const OWN_MIGRATIONS: Record<string, Migration> = terminalSessionMigrations;

// @unit terminal.open-storage Open the terminal process's own SQLite file and migrate it
export async function openTerminalStorage(path: string): Promise<TerminalDb> {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  sqlite.run("PRAGMA journal_mode = WAL;");
  const db = new Kysely<TerminalSchema>({ dialect: new BunSqliteDialect({ database: sqlite }) });
  const migrator = new Migrator({
    db,
    provider: { getMigrations: async () => OWN_MIGRATIONS },
  });
  const { error } = await migrator.migrateToLatest();
  if (error) throw error;
  return db;
}
