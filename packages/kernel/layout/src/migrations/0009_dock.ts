import type { Migration } from "@pane-ade/db";

export const Migration0009: Migration = {
  async up(db) {
    await db.schema
      .createTable("dock")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("root", "text", (col) => col.notNull())
      .execute();
  },
  async down(db) {
    await db.schema.dropTable("dock").execute();
  },
};
