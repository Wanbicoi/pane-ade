import type { Migration } from "@pane-ade/db";

export const Migration0002: Migration = {
  async up(db) {
    await db.schema
      .createTable("panes")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("workspace_id", "text", (col) =>
        col.notNull().references("workspaces.id").onDelete("cascade"),
      )
      .addColumn("type", "text", (col) => col.notNull())
      .addColumn("title", "text")
      .addColumn("config", "text", (col) => col.notNull().defaultTo("{}"))
      .addColumn("sort", "integer", (col) => col.notNull().defaultTo(0))
      .addColumn("created_at", "integer", (col) => col.notNull())
      .addColumn("updated_at", "integer", (col) => col.notNull())
      .execute();

    await db.schema
      .createTable("layout")
      .addColumn("workspace_id", "text", (col) =>
        col.primaryKey().references("workspaces.id").onDelete("cascade"),
      )
      .addColumn("root", "text", (col) => col.notNull())
      .execute();
  },
  async down(db) {
    await db.schema.dropTable("layout").execute();
    await db.schema.dropTable("panes").execute();
  },
};
