import type { Migration } from "kysely";

/*
 * NOTE: Agent records now live in the agents process's own database file. The table
 * in the shared database is no longer read or written, so it is dropped; agent
 * history starts fresh after the upgrade, which was the agreed trade for owning
 * its storage.
 */
export const Migration0008: Migration = {
  async up(db) {
    await db.schema.dropTable("agent_records").ifExists().execute();
  },
  async down() {
    // NOTE: The table's data is gone and nothing reads it; there is nothing to restore.
  },
};
