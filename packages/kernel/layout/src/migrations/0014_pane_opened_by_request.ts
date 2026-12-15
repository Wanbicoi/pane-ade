import type { Migration } from "@pane-ade/db";

/**
 * A pane records whether an open request made it from `opened_by`, so the header shows the
 * opener only for a request, not for a tab or split of the same pane.
 */
export const Migration0014: Migration = {
  async up(db) {
    await db.schema
      .alterTable("panes")
      .addColumn("opened_by_request", "integer", (col) => col.notNull().defaultTo(0))
      .execute();
  },
  async down(db) {
    await db.schema.alterTable("panes").dropColumn("opened_by_request").execute();
  },
};
