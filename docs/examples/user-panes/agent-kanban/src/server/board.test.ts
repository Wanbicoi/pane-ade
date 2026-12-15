import { expect, test } from "bun:test";
import type { AgentRecordView } from "@pane-ade/contracts/agents";
import { migrate, openPaneDatabase } from "@pane-ade/db";
import { markReopened, markReopening, readBoard, syncCards } from "./board.ts";
import { type Db, type KanbanSchema, migrations } from "./schema.ts";

function agent(overrides: Partial<AgentRecordView>): AgentRecordView {
  return {
    id: "p1:null",
    paneId: "p1",
    recordId: null,
    app: "claude",
    title: "Fix",
    msg: null,
    kind: null,
    progress: null,
    state: "working",
    firstSeenAt: 1,
    lastSeenAt: 1,
    ...overrides,
  };
}

async function fresh(): Promise<Db> {
  const db: Db = openPaneDatabase<KanbanSchema>(":memory:");
  await migrate(db, migrations);
  return db;
}

test("an ended card reopened into a new pane takes that pane's agent, notes and place", async () => {
  const db = await fresh();
  const place = { type: "terminal", config: { cwd: "/work" } };
  const site = { place, workspaceId: "w1" };
  await syncCards(db, [agent({ id: "p1:null", paneId: "p1" })], { sites: new Map([["p1", site]]) });
  await db
    .insertInto("note")
    .values({ id: "n1", card_id: "p1:null", text: "keep", created_at: 1 })
    .execute();
  expect((await readBoard(db, [])).cards[0]?.ended).toBe(true);
  expect((await readBoard(db, [])).cards[0]?.workspaceId).toBe("w1");

  await markReopened(db, "p1:null", "p9");
  const reported = [agent({ id: "p9:null", paneId: "p9" })];
  await syncCards(db, reported, { sites: new Map() });
  const board = await readBoard(db, reported);
  expect(board.cards.map((card) => card.id)).toEqual(["p9:null"]);
  expect(board.cards[0]?.ended).toBe(false);
  expect(board.cards[0]?.notes.map((note) => note.text)).toEqual(["keep"]);
  expect(board.cards[0]?.place).toEqual(place);
});

test("a reopen holds a new agent's card until it links the pane, then the agent takes the ended card", async () => {
  const db = await fresh();
  const place = { type: "terminal", config: { cwd: "/work" } };
  const site = { place, workspaceId: "w1" };
  await syncCards(db, [agent({ id: "p1:null", paneId: "p1" })], { sites: new Map([["p1", site]]) });
  await db
    .insertInto("note")
    .values({ id: "n1", card_id: "p1:null", text: "keep", created_at: 1 })
    .execute();

  const now = 1_000_000;
  await markReopening(db, "p1:null", now);
  // The new pane's agent reports before the reopen links the pane: it gets no card yet...
  const reported = [agent({ id: "p9:null", paneId: "p9" })];
  await syncCards(db, reported, { sites: new Map(), now: now + 1 });
  expect((await readBoard(db, reported)).cards.map((card) => card.id)).toEqual(["p1:null"]);
  // ...then the reopen links it, and the agent takes the ended card.
  await markReopened(db, "p1:null", "p9");
  await syncCards(db, reported, { sites: new Map(), now: now + 2 });

  const board = await readBoard(db, reported);
  expect(board.cards.map((card) => card.id)).toEqual(["p9:null"]);
  expect(board.cards[0]?.ended).toBe(false);
  expect(board.cards[0]?.notes.map((note) => note.text)).toEqual(["keep"]);
  expect(board.cards[0]?.place).toEqual(place);
});

test("a taken card keeps its name until the agent names itself", async () => {
  const db = await fresh();
  const site = { place: { type: "acp", config: {} }, workspaceId: "w1" };
  await syncCards(
    db,
    [agent({ id: "p1:null", paneId: "p1", title: "Fix login", app: "Claude Agent" })],
    { sites: new Map([["p1", site]]) },
  );
  const now = 1_000_000;
  await markReopening(db, "p1:null", now);
  await markReopened(db, "p1:null", "p9");
  const reported = [agent({ id: "p9:null", paneId: "p9", title: null, app: null })];
  await syncCards(db, reported, { sites: new Map(), now: now + 1 });

  const board = await readBoard(db, reported);
  expect(board.cards.map((card) => card.id)).toEqual(["p9:null"]);
  expect(board.cards[0]).toMatchObject({ title: "Fix login", app: "Claude Agent" });
});

test("a reopen that never links its pane stops holding back new agents' cards", async () => {
  const db = await fresh();
  await syncCards(db, [agent({ id: "p1:null", paneId: "p1" })], { sites: new Map() });
  const now = 1_000_000;
  await markReopening(db, "p1:null", now);
  const reported = [agent({ id: "p9:null", paneId: "p9" })];
  await syncCards(db, reported, { sites: new Map(), now: now + 30_000 });

  const ids = (await readBoard(db, reported)).cards.map((card) => card.id);
  expect(ids).toContain("p9:null");
});

test("an item is kept by sync and never ends", async () => {
  const db = await fresh();
  const first = await db.selectFrom("board_column").select("id").executeTakeFirstOrThrow();
  await db
    .insertInto("card")
    .values({
      id: "u1",
      column_id: first.id,
      position: 0,
      kind: "item",
      title: "Buy milk",
      snapshot: null,
    })
    .execute();
  await syncCards(db, [], { sites: new Map() });
  const board = await readBoard(db, []);
  expect(board.cards).toHaveLength(1);
  expect(board.cards[0]).toMatchObject({ id: "u1", item: true, title: "Buy milk", ended: false });
});
