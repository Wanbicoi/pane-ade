import type { Migration } from "@pane-ade/db";

/** NOTE: Workspaces are flat again: 0002's grouping link has no reader. */
export const Migration0003: Migration = {
  async up(db) {
    await db.schema.alterTable("workspaces").dropColumn("parent_id").execute();
  },
  async down(db) {
    await db.schema.alterTable("workspaces").addColumn("parent_id", "text").execute();
  },
};
