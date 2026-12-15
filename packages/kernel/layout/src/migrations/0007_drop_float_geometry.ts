import type { Migration } from "@pane-ade/db";

export const Migration0007: Migration = {
  async up(db) {
    await db.schema.alterTable("panes").dropColumn("float_z").execute();
    await db.schema.alterTable("panes").dropColumn("float_rect").execute();
  },
  async down(db) {
    await db.schema.alterTable("panes").addColumn("float_rect", "text").execute();
    await db.schema
      .alterTable("panes")
      .addColumn("float_z", "integer", (col) => col.notNull().defaultTo(0))
      .execute();
  },
};
