import type { AgentRecordView } from "@pane-ade/contracts/agents";
import type { Board, Card, Column, Drop, Note, PaneSite, Snapshot } from "../shared/index.ts";
import { moveBefore } from "../shared/order.ts";
import { parseSnapshot, rowsOf, snapshotOf } from "./agents.ts";
import type { Db } from "./schema.ts";

export async function columns(db: Db): Promise<Column[]> {
  const rows = await db.selectFrom("board_column").selectAll().orderBy("position").execute();
  return rows.map((row) => ({ id: row.id, title: row.title, width: row.width }));
}

export async function cardIdsIn(db: Db, columnId: string): Promise<string[]> {
  const rows = await db
    .selectFrom("card")
    .select("id")
    .where("column_id", "=", columnId)
    .orderBy("position")
    .execute();
  return rows.map((row) => row.id);
}

/** Rewrite a column's positions from an ordered list of card ids, moving them into it. */
export async function renumber(
  db: Db,
  columnId: string,
  cardIds: readonly string[],
): Promise<void> {
  // Each update is one row of one transaction and the order is the list's, so they run in turn.
  for (const [position, cardId] of cardIds.entries()) {
    await db
      .updateTable("card")
      .set({ column_id: columnId, position })
      .where("id", "=", cardId)
      .execute();
  }
}

/** Put a card where the user dropped it. */
export async function placeCard(db: Db, cardId: string, drop: Drop): Promise<void> {
  const card = await db
    .selectFrom("card")
    .select("column_id")
    .where("id", "=", cardId)
    .executeTakeFirst();
  if (card === undefined) throw new Error(`No card ${cardId}`);
  const target = await db
    .selectFrom("board_column")
    .select("id")
    .where("id", "=", drop.column)
    .executeTakeFirst();
  if (target === undefined) throw new Error(`No column ${drop.column}`);
  const from = await cardIdsIn(db, card.column_id);
  if (card.column_id === drop.column) {
    await renumber(db, drop.column, moveBefore(from, cardId, drop.beforeId));
    return;
  }
  const into = await cardIdsIn(db, drop.column);
  await renumber(
    db,
    card.column_id,
    from.filter((id) => id !== cardId),
  );
  await renumber(db, drop.column, moveBefore([...into, cardId], cardId, drop.beforeId));
}

/** How long a reopen holds back cards for new agents before it counts as cancelled. */
const REOPEN_WAIT_MS = 30_000;

/**
 * Keep one agent card per row the agents pane lists. A card for an agent seen for the first time
 * goes last in the first column; that is the only placement the pane makes on its own. A card
 * whose agent is listed again gets its snapshot refreshed, and a card whose agent is gone is
 * left alone. An agent's place and workspace are kept when its pane is not in `sites` (it has
 * closed), so an ended card can still reopen it. While an ended card is being reopened, a new
 * agent gets no card of its own: it waits to take that card, or the wait times out. An ended card
 * reopened into a new agent's pane takes that agent (its notes too). One transaction, so two
 * overlapping syncs cannot both create the same card.
 */
export async function syncCards(
  db: Db,
  agents: readonly AgentRecordView[],
  { sites, now = Date.now() }: { sites: ReadonlyMap<string, PaneSite>; now?: number },
): Promise<void> {
  const live = rowsOf(agents);
  const liveIds = new Set(live.map((agent) => agent.id));
  await db.transaction().execute(async (trx) => {
    const first = (await columns(trx))[0];
    if (first === undefined) throw new Error("The board has no columns");
    const stored = await trx
      .selectFrom("card")
      .select(["id", "snapshot"])
      .where("kind", "=", "agent")
      .execute();
    const reopening = stored.some((row) => {
      if (row.snapshot === null || liveIds.has(row.id)) return false;
      const since = parseSnapshot(row.snapshot).reopening;
      return since !== null && now - since < REOPEN_WAIT_MS;
    });
    const snapshots = new Map(stored.map((row) => [row.id, row.snapshot]));
    const order = await cardIdsIn(trx, first.id);
    let next = order.length;
    // One agent at a time: each fresh card takes the next position after the one before it.
    for (const agent of live) {
      const known = snapshots.get(agent.id);
      if (known !== undefined) {
        const site = siteOf(sites, agent.paneId, known);
        const snapshot = JSON.stringify(snapshotOf(agent, site));
        await trx.updateTable("card").set({ snapshot }).where("id", "=", agent.id).execute();
        continue;
      }
      // An ended card reopened into this agent's pane takes the agent: same card, same notes.
      const adopted = stored.find(
        (row) =>
          !liveIds.has(row.id) &&
          row.snapshot !== null &&
          parseSnapshot(row.snapshot).reopenedAs === agent.paneId,
      );
      if (adopted !== undefined && adopted.snapshot !== null) {
        const site = siteOf(sites, agent.paneId, adopted.snapshot);
        const snapshot = JSON.stringify(
          takenSnapshot(agent, site, parseSnapshot(adopted.snapshot)),
        );
        await trx
          .updateTable("note")
          .set({ card_id: agent.id })
          .where("card_id", "=", adopted.id)
          .execute();
        await trx
          .updateTable("card")
          .set({ id: agent.id, snapshot })
          .where("id", "=", adopted.id)
          .execute();
        snapshots.delete(adopted.id);
        continue;
      }
      // Until a reopen links its pane, the agent that reports there may be the one it takes.
      if (reopening) continue;
      const snapshot = JSON.stringify(snapshotOf(agent, siteOf(sites, agent.paneId, null)));
      await trx
        .insertInto("card")
        .values({
          id: agent.id,
          column_id: first.id,
          position: next,
          kind: "agent",
          title: null,
          snapshot,
        })
        .execute();
      next += 1;
    }
  });
}

/** Where an agent's pane is: the live site when the layout has it, else the one a snapshot kept. */
function siteOf(
  sites: ReadonlyMap<string, PaneSite>,
  paneId: string,
  stored: string | null,
): PaneSite {
  const live = sites.get(paneId);
  if (live !== undefined) return live;
  if (stored === null) return { place: null, workspaceId: null };
  const snapshot = parseSnapshot(stored);
  return { place: snapshot.place, workspaceId: snapshot.workspaceId };
}

/** Edit the snapshot of an agent card; only an agent card has one. */
async function editSnapshot(
  db: Db,
  cardId: string,
  edit: (snapshot: Snapshot) => Snapshot,
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const card = await trx
      .selectFrom("card")
      .select(["kind", "snapshot"])
      .where("id", "=", cardId)
      .executeTakeFirst();
    if (card?.kind !== "agent" || card.snapshot === null) {
      throw new Error(`No agent card ${cardId}`);
    }
    await trx
      .updateTable("card")
      .set({ snapshot: JSON.stringify(edit(parseSnapshot(card.snapshot))) })
      .where("id", "=", cardId)
      .execute();
  });
}

/**
 * Mark an ended agent card as being reopened from `now`: until the reopen links its pane or is
 * cancelled, a new agent gets no card of its own, so it can take this one.
 */
export async function markReopening(db: Db, cardId: string, now: number): Promise<void> {
  await editSnapshot(db, cardId, (snapshot) => ({ ...snapshot, reopening: now }));
}

/**
 * Link an ended agent card to the pane it was reopened into, so the agent that reports there
 * takes the card. A null `paneId` cancels the reopen: the card goes back to waiting as it was.
 */
export async function markReopened(db: Db, cardId: string, paneId: string | null): Promise<void> {
  await editSnapshot(db, cardId, (snapshot) => ({
    ...snapshot,
    reopenedAs: paneId ?? snapshot.reopenedAs,
    reopening: null,
  }));
}

/**
 * The snapshot an ended card takes when an agent takes it over: the agent's own name where it has
 * one yet, otherwise the name the card already had, so a reopen does not rename the card.
 */
function takenSnapshot(agent: AgentRecordView, site: PaneSite, kept: Snapshot): Snapshot {
  return {
    ...snapshotOf(agent, site),
    title: agent.title ?? kept.title,
    app: agent.app ?? kept.app,
    reopening: null,
  };
}

/** The board as stored, with each agent card marked ended when its agent is not listed any more. */
export async function readBoard(db: Db, agents: readonly AgentRecordView[]): Promise<Board> {
  const live = new Set(rowsOf(agents).map((agent) => agent.id));
  const cols = await columns(db);
  const columnOrder = new Map(cols.map((column, index) => [column.id, index]));
  const noteRows = await db.selectFrom("note").selectAll().orderBy("created_at").execute();
  const notes = new Map<string, Note[]>();
  for (const row of noteRows) {
    notes.set(row.card_id, [...(notes.get(row.card_id) ?? []), { id: row.id, text: row.text }]);
  }
  const rows = await db.selectFrom("card").selectAll().execute();
  const cards: Card[] = rows
    .filter((row) => columnOrder.has(row.column_id))
    .sort(
      (a, b) =>
        (columnOrder.get(a.column_id) ?? 0) - (columnOrder.get(b.column_id) ?? 0) ||
        a.position - b.position,
    )
    .map((row) => {
      const base = {
        id: row.id,
        column: row.column_id,
        notes: notes.get(row.id) ?? [],
      };
      if (row.kind === "item") {
        return {
          ...base,
          item: true,
          title: row.title,
          paneId: null,
          recordId: null,
          app: null,
          kind: null,
          progress: null,
          state: null,
          place: null,
          workspaceId: null,
          ended: false,
        };
      }
      const snapshot = parseSnapshot(row.snapshot ?? "");
      return {
        ...base,
        item: false,
        title: snapshot.title,
        paneId: snapshot.paneId,
        recordId: snapshot.recordId,
        app: snapshot.app,
        kind: snapshot.kind,
        progress: snapshot.progress,
        state: snapshot.state,
        place: snapshot.place,
        workspaceId: snapshot.workspaceId,
        ended: !live.has(row.id),
      };
    });
  return { columns: cols, cards };
}
