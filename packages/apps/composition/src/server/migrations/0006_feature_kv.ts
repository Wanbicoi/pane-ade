import type { Migration } from "@pane-ade/db";

export const Migration0006: Migration = {
  async up(db) {
    await db.schema
      .createTable("feature_kv")
      .addColumn("feature_id", "text", (col) => col.notNull())
      .addColumn("key", "text", (col) => col.notNull())
      .addColumn("value", "text", (col) => col.notNull())
      .addColumn("updated_at", "integer", (col) => col.notNull())
      .addPrimaryKeyConstraint("feature_kv_pkey", ["feature_id", "key"])
      .execute();
  },
  async down(db) {
    await db.schema.dropTable("feature_kv").execute();
  },
};
