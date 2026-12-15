import { sql } from "kysely";
import { encodeJson } from "./json.ts";
import type { PaneAdeDatabase } from "./schema.ts";

function likePrefix(prefix: string): string {
  return `${prefix.replace(/[\\%_]/g, "\\$&")}%`;
}

/** Structurally matches `@pane-ade/core`'s `Storage`; the db package does not import core vocabulary. */
interface PaneStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  list(prefix?: string): Promise<string[]>;
}

// @unit db.pane-store Create a pane-scoped key/value store
// Structurally implements `@pane-ade/core`'s `Storage`; the db package
// does not import the core vocabulary.
export function createPaneStore(db: PaneAdeDatabase, panePackageId: string): PaneStore {
  return {
    async get(key: string) {
      const row = await db
        .selectFrom("feature_kv")
        .select("value")
        .where("feature_id", "=", panePackageId)
        .where("key", "=", key)
        .executeTakeFirst();
      if (!row) return undefined;
      try {
        const value: unknown = JSON.parse(row.value);
        return value;
      } catch {
        return undefined;
      }
    },
    async set(key: string, value: unknown) {
      const encoded = encodeJson(value, `pane "${panePackageId}" key "${key}"`);
      await db
        .insertInto("feature_kv")
        .values({ feature_id: panePackageId, key, value: encoded, updated_at: Date.now() })
        .onConflict((oc) =>
          oc.columns(["feature_id", "key"]).doUpdateSet({ value: encoded, updated_at: Date.now() }),
        )
        .execute();
    },
    async delete(key: string) {
      await db
        .deleteFrom("feature_kv")
        .where("feature_id", "=", panePackageId)
        .where("key", "=", key)
        .execute();
    },
    async list(prefix = "") {
      const rows = await db
        .selectFrom("feature_kv")
        .select("key")
        .where("feature_id", "=", panePackageId)
        .where(sql<boolean>`key LIKE ${likePrefix(prefix)} ESCAPE '\\'`)
        .orderBy("key")
        .execute();
      return rows.map((row) => row.key);
    },
  };
}
