import type { Migration } from "@pane-ade/db";

export const Migration0001: Migration = {
  async up(db) {
    await db.schema
      .createTable("settings")
      .addColumn("key", "text", (col) => col.primaryKey())
      .addColumn("value", "text", (col) => col.notNull())
      .execute();

    await db.schema
      .createTable("workspaces")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("name", "text", (col) => col.notNull())
      .addColumn("path", "text", (col) => col.notNull().unique())
      .addColumn("created_at", "integer", (col) => col.notNull())
      .addColumn("updated_at", "integer", (col) => col.notNull())
      .execute();
  },
  async down(db) {
    await db.schema.dropTable("workspaces").execute();
    await db.schema.dropTable("settings").execute();
  },
};
