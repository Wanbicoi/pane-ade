import type { Migration } from "kysely";

export const Migration0003: Migration = {
  async up(db) {
    await db.schema
      .createTable("terminal_sessions")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("pane_id", "text", (col) => col.notNull())
      .addColumn("pid", "integer")
      .addColumn("cwd", "text", (col) => col.notNull())
      .addColumn("argv", "text", (col) => col.notNull().defaultTo("[]"))
      .addColumn("started_at", "integer", (col) => col.notNull())
      .addColumn("ended_at", "integer")
      .addColumn("exit_code", "integer")
      .execute();
    await db.schema
      .createIndex("terminal_sessions_pane_id_idx")
      .on("terminal_sessions")
      .column("pane_id")
      .execute();
  },
  async down(db) {
    await db.schema.dropTable("terminal_sessions").execute();
  },
};
