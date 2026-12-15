import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { Kysely, type Migration, Migrator } from "kysely";
import { BunSqliteDialect } from "kysely-bun-sqlite";
import { Migration0004 } from "./migrations/0004_agents.ts";
import type { AgentDb, AgentDbSchema } from "./store.ts";

const OWN_MIGRATIONS: Record<string, Migration> = { "0001_agent_records": Migration0004 };

// @unit agent.open-storage Open the agents process's own SQLite file and migrate it
export async function openAgentStorage(path: string): Promise<AgentDb> {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  sqlite.run("PRAGMA journal_mode = WAL;");
  const db = new Kysely<AgentDbSchema>({ dialect: new BunSqliteDialect({ database: sqlite }) });
  const migrator = new Migrator({
    db,
    provider: { getMigrations: async () => OWN_MIGRATIONS },
  });
  const { error } = await migrator.migrateToLatest();
  if (error) throw error;
  return db;
}
