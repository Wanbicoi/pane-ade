import { randomUUID } from "node:crypto";
import { z } from "@pane-ade/sdk/server";
import { type Kysely, sql } from "kysely";

// The pane's own tables. Placement is stored here and only changed by the methods in
// `index.ts`, each of which answers one manual action. Nothing reads an agent's state to
// place a card.
export interface KanbanSchema {
  board_column: { id: string; title: string; position: number; width: number | null };
  // One row per card. An agent card's id is its agent's record id and its `snapshot` is the
  // agent's last report as JSON (see `parseSnapshot`); an item's id is a uuid and it has a `title`.
  card: {
    id: string;
    column_id: string;
    position: number;
    kind: "agent" | "item";
    title: string | null;
    snapshot: string | null;
  };
  note: { id: string; card_id: string; text: string; created_at: number };
}

export type Db = Kysely<KanbanSchema>;

const STARTING_COLUMNS = ["Backlog", "Doing", "Done"];

// Migrations are append-only: a pane database records every name it has run, so a shipped
// migration is never edited, renamed or removed. Changes go in a new migration.
export const migrations = {
  "0001_board": {
    async up(db: Db): Promise<void> {
      await db.schema
        .createTable("board_column")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("title", "text", (c) => c.notNull())
        .addColumn("position", "integer", (c) => c.notNull())
        .execute();
      await db.schema
        .createTable("card")
        .addColumn("agent_id", "text", (c) => c.primaryKey())
        .addColumn("column_id", "text", (c) => c.notNull())
        .addColumn("position", "integer", (c) => c.notNull())
        .addColumn("snapshot", "text", (c) => c.notNull())
        .execute();
      await db.schema
        .createTable("note")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("agent_id", "text", (c) => c.notNull())
        .addColumn("text", "text", (c) => c.notNull())
        .addColumn("created_at", "integer", (c) => c.notNull())
        .execute();
      // Inserts are ordered: a column's position is its place in this list.
      for (const [position, title] of STARTING_COLUMNS.entries()) {
        await db.insertInto("board_column").values({ id: randomUUID(), title, position }).execute();
      }
    },
  },
  "0002_column_width": {
    async up(db: Db): Promise<void> {
      // Null is the default width; the user's drag on a column's edge sets it.
      await db.schema.alterTable("board_column").addColumn("width", "integer").execute();
    },
  },
  "0003_card_items": {
    async up(db: Db): Promise<void> {
      // Cards become one table keyed by their own id: an agent card keeps its agent's id, and
      // its notes follow it. Existing rows are copied, so no board or note is lost.
      await db.schema
        .createTable("card_items")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("column_id", "text", (c) => c.notNull())
        .addColumn("position", "integer", (c) => c.notNull())
        .addColumn("kind", "text", (c) => c.notNull())
        .addColumn("title", "text")
        .addColumn("snapshot", "text")
        .execute();
      await sql`insert into card_items (id, column_id, position, kind, title, snapshot)
        select agent_id, column_id, position, 'agent', null, snapshot from card`.execute(db);
      await db.schema.dropTable("card").execute();
      await db.schema.alterTable("card_items").renameTo("card").execute();

      await db.schema
        .createTable("note_items")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("card_id", "text", (c) => c.notNull())
        .addColumn("text", "text", (c) => c.notNull())
        .addColumn("created_at", "integer", (c) => c.notNull())
        .execute();
      await sql`insert into note_items (id, card_id, text, created_at)
        select id, agent_id, text, created_at from note`.execute(db);
      await db.schema.dropTable("note").execute();
      await db.schema.alterTable("note_items").renameTo("note").execute();
    },
  },
  "0004_snapshot_fields": {
    async up(db: Db): Promise<void> {
      const rows = await db
        .selectFrom("card")
        .select(["id", "snapshot"])
        .where("kind", "=", "agent")
        .where("snapshot", "is not", null)
        .execute();
      await Promise.all(
        rows.map((row) => {
          const snapshot = z
            .record(z.string(), z.unknown())
            .parse(JSON.parse(row.snapshot ?? "{}"));
          return db
            .updateTable("card")
            .set({ snapshot: JSON.stringify({ place: null, reopenedAs: null, ...snapshot }) })
            .where("id", "=", row.id)
            .execute();
        }),
      );
    },
  },
  "0005_snapshot_workspace": {
    async up(db: Db): Promise<void> {
      // A card's pane workspace is unknown until its agent reports again; null is that answer,
      // and the next sync fills it in for every listed agent.
      const rows = await db
        .selectFrom("card")
        .select(["id", "snapshot"])
        .where("kind", "=", "agent")
        .where("snapshot", "is not", null)
        .execute();
      await Promise.all(
        rows.map((row) => {
          const snapshot = z
            .record(z.string(), z.unknown())
            .parse(JSON.parse(row.snapshot ?? "{}"));
          return db
            .updateTable("card")
            .set({ snapshot: JSON.stringify({ workspaceId: null, ...snapshot }) })
            .where("id", "=", row.id)
            .execute();
        }),
      );
    },
  },
  "0006_snapshot_reopening": {
    async up(db: Db): Promise<void> {
      // No reopen is pending on a card that predates the field.
      const rows = await db
        .selectFrom("card")
        .select(["id", "snapshot"])
        .where("kind", "=", "agent")
        .where("snapshot", "is not", null)
        .execute();
      await Promise.all(
        rows.map((row) => {
          const snapshot = z
            .record(z.string(), z.unknown())
            .parse(JSON.parse(row.snapshot ?? "{}"));
          return db
            .updateTable("card")
            .set({ snapshot: JSON.stringify({ reopening: null, ...snapshot }) })
            .where("id", "=", row.id)
            .execute();
        }),
      );
    },
  },
};
