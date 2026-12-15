import type { Migration } from "@pane-ade/db";

/**
 * A pane records the pane it was opened from, so it knows whose work it shows. Closing
 * the opening pane clears the column (`set null`) and leaves the pane.
 */
export const Migration0013: Migration = {
  async up(db) {
    await db.schema
      .alterTable("panes")
      .addColumn("opened_by", "text", (col) => col.references("panes.id").onDelete("set null"))
      .execute();
  },
  async down(db) {
    await db.schema.alterTable("panes").dropColumn("opened_by").execute();
  },
};
