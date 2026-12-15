import type { Migration } from "@pane-ade/db";
import { sql } from "kysely";

/*
 * A workspace names the host it runs on (`local` unless set), and a path is
 * unique per host, not across hosts: `/srv/app` on this machine and on
 * another are two workspaces.
 *
 * SQLite cannot change a UNIQUE constraint in place, so the table is rebuilt.
 * Panes and layouts reference it with ON DELETE CASCADE, so the rebuild runs
 * with foreign keys off (a DROP would otherwise delete them) and is checked
 * before they come back on. Kysely's SQLite adapter runs a migration outside a
 * transaction, which is what lets the pragma take effect.
 */
export const Migration0004: Migration = {
  async up(db) {
    await sql`PRAGMA foreign_keys = OFF`.execute(db);
    try {
      await db.transaction().execute(async (trx) => {
        await trx.schema
          .createTable("workspaces_next")
          .addColumn("id", "text", (col) => col.primaryKey())
          .addColumn("name", "text", (col) => col.notNull())
          .addColumn("host", "text", (col) => col.notNull().defaultTo("local"))
          .addColumn("path", "text", (col) => col.notNull())
          .addColumn("created_at", "integer", (col) => col.notNull())
          .addColumn("updated_at", "integer", (col) => col.notNull())
          .addUniqueConstraint("workspaces_host_path", ["host", "path"])
          .execute();
        await sql`
          INSERT INTO workspaces_next (id, name, host, path, created_at, updated_at)
          SELECT id, name, 'local', path, created_at, updated_at FROM workspaces
        `.execute(trx);
        await trx.schema.dropTable("workspaces").execute();
        await trx.schema.alterTable("workspaces_next").renameTo("workspaces").execute();
        const broken = await sql`PRAGMA foreign_key_check`.execute(trx);
        if (broken.rows.length > 0) {
          throw new Error("rebuilding workspaces left rows that reference a missing workspace");
        }
      });
    } finally {
      await sql`PRAGMA foreign_keys = ON`.execute(db);
    }
  },

  async down(db) {
    await sql`PRAGMA foreign_keys = OFF`.execute(db);
    try {
      await db.transaction().execute(async (trx) => {
        await trx.schema
          .createTable("workspaces_prev")
          .addColumn("id", "text", (col) => col.primaryKey())
          .addColumn("name", "text", (col) => col.notNull())
          .addColumn("path", "text", (col) => col.notNull().unique())
          .addColumn("created_at", "integer", (col) => col.notNull())
          .addColumn("updated_at", "integer", (col) => col.notNull())
          .execute();
        await sql`
          INSERT INTO workspaces_prev (id, name, path, created_at, updated_at)
          SELECT id, name, path, created_at, updated_at FROM workspaces WHERE host = 'local'
        `.execute(trx);
        await trx.schema.dropTable("workspaces").execute();
        await trx.schema.alterTable("workspaces_prev").renameTo("workspaces").execute();
      });
    } finally {
      await sql`PRAGMA foreign_keys = ON`.execute(db);
    }
  },
};
