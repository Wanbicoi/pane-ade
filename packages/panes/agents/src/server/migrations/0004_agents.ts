import type { Migration } from "kysely";

export const Migration0004: Migration = {
  async up(db) {
    await db.schema
      .createTable("agent_records")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("pane_id", "text", (col) => col.notNull())
      .addColumn("record_id", "text")
      .addColumn("app", "text")
      .addColumn("title", "text")
      .addColumn("msg", "text")
      .addColumn("kind", "text")
      .addColumn("progress", "integer")
      .addColumn("state", "text", (col) => col.notNull())
      .addColumn("first_seen_at", "integer", (col) => col.notNull())
      .addColumn("last_seen_at", "integer", (col) => col.notNull())
      .execute();
    await db.schema
      .createIndex("agent_records_pane_id_idx")
      .on("agent_records")
      .column("pane_id")
      .execute();
  },
  async down(db) {
    await db.schema.dropTable("agent_records").execute();
  },
};
