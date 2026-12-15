import type { Migration } from "@pane-ade/db";

/** A workspace shows a theme icon on the bar; every workspace starts with the folder icon. */
export const Migration0005: Migration = {
  async up(db) {
    await db.schema
      .alterTable("workspaces")
      .addColumn("icon", "text", (col) => col.notNull().defaultTo("folder-open"))
      .execute();
  },
  async down(db) {
    await db.schema.alterTable("workspaces").dropColumn("icon").execute();
  },
};
