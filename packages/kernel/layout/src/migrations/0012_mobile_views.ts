import type { Migration } from "@pane-ade/db";

/**
 * A workspace's mobile view (history, shown pane, pins) lives on the server so every phone
 * shares it. The reserved "mobile" scope, which held a phone's own panes apart from the
 * workspaces, goes: a phone's panes are now panes of the workspace.
 */
export const Migration0012: Migration = {
  async up(db) {
    await db.schema
      .createTable("mobile_views")
      .addColumn("workspace_id", "text", (col) =>
        col.primaryKey().references("workspaces.id").onDelete("cascade"),
      )
      .addColumn("view", "text", (col) => col.notNull())
      .execute();
    // Its panes and layout row go with it (both reference the workspace row).
    await db.deleteFrom("workspaces").where("id", "=", "mobile").execute();
  },
  async down(db) {
    await db.schema.dropTable("mobile_views").execute();
  },
};
