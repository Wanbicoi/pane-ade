import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate, openPaneDatabase } from "@pane-ade/db";
import { parseSnapshot } from "./agents.ts";
import { type Db, type KanbanSchema, migrations } from "./schema.ts";

// A database as the pane wrote it before the card rework: 0001 and 0002 applied, agent-keyed rows.
test("a pane database from before the card rework keeps its cards and notes", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "kanban-schema-")), "pane.db");
  const old = openPaneDatabase<unknown>(path) as unknown as Db;
  await migrate(old, {
    "0001_board": migrations["0001_board"],
    "0002_column_width": migrations["0002_column_width"],
  });
  const raw = old as unknown as import("kysely").Kysely<Record<string, Record<string, unknown>>>;
  await raw
    .insertInto("card")
    .values({ agent_id: "p1:rec", column_id: "col", position: 0, snapshot: "{}" })
    .execute();
  await raw
    .insertInto("note")
    .values({ id: "n1", agent_id: "p1:rec", text: "keep", created_at: 1 })
    .execute();

  const db = openPaneDatabase<KanbanSchema>(path);
  await migrate(db, migrations);

  const card = await db.selectFrom("card").selectAll().execute();
  expect(card).toEqual([
    {
      id: "p1:rec",
      column_id: "col",
      position: 0,
      kind: "agent",
      title: null,
      snapshot: '{"reopening":null,"workspaceId":null,"place":null,"reopenedAs":null}',
    },
  ]);
  const note = await db.selectFrom("note").selectAll().execute();
  expect(note).toEqual([{ id: "n1", card_id: "p1:rec", text: "keep", created_at: 1 }]);
});

test("a snapshot from before place and reopenedAs parses after migrating", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "kanban-schema-")), "pane.db");
  const old = openPaneDatabase<unknown>(path) as unknown as Db;
  await migrate(old, {
    "0001_board": migrations["0001_board"],
    "0002_column_width": migrations["0002_column_width"],
    "0003_card_items": migrations["0003_card_items"],
  });
  const legacy = {
    paneId: "p1",
    recordId: null,
    title: "Fix",
    app: "Claude Agent",
    kind: "question",
    progress: null,
    state: "working",
  } as const;
  const raw = old as unknown as import("kysely").Kysely<Record<string, Record<string, unknown>>>;
  await raw
    .insertInto("card")
    .values({
      id: "p1:rec",
      column_id: "col",
      position: 0,
      kind: "agent",
      title: null,
      snapshot: JSON.stringify(legacy),
    })
    .execute();

  const db = openPaneDatabase<KanbanSchema>(path);
  await migrate(db, migrations);

  const row = await db
    .selectFrom("card")
    .select("snapshot")
    .where("id", "=", "p1:rec")
    .executeTakeFirstOrThrow();
  expect(parseSnapshot(row.snapshot ?? "")).toEqual({
    ...legacy,
    place: null,
    workspaceId: null,
    reopenedAs: null,
    reopening: null,
  });
});
