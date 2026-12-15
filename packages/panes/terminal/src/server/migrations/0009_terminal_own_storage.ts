import type { Migration } from "kysely";

/*
 * NOTE: The session log now lives in the terminal process's own database file. The
 * table in the shared database is no longer read or written, so it is dropped.
 * Nothing ever read the log back, so no history that mattered is lost.
 */
export const Migration0009: Migration = {
  async up(db) {
    await db.schema.dropTable("terminal_sessions").ifExists().execute();
  },
  async down() {
    // NOTE: Write-only data that is gone; there is nothing to restore.
  },
};
