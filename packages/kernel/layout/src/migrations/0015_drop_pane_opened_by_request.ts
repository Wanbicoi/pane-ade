import type { Migration } from "@pane-ade/db";

/** The opener arrow follows `opened_by` alone, so the request flag column goes. */
export const Migration0015: Migration = {
  async up(db) {
    await db.schema.alterTable("panes").dropColumn("opened_by_request").execute();
  },
  async down(db) {
    await db.schema
      .alterTable("panes")
      .addColumn("opened_by_request", "integer", (col) => col.notNull().defaultTo(0))
      .execute();
  },
};
