import { randomUUID } from "node:crypto";
import { AGENTS } from "@pane-ade/contracts/agents";
import { defineServerPane, method, type PaneHostContext } from "@pane-ade/sdk/server";
import { type Board, COLUMN_WIDTH } from "../shared/index.ts";
import {
  addColumnParams,
  addItemParams,
  addNoteParams,
  cardParams,
  columnParams,
  moveCardParams,
  moveColumnParams,
  noteParams,
  renameColumnParams,
  renameItemParams,
  reopeningParams,
  reopenParams,
  resizeColumnParams,
} from "../shared/methods.ts";
import { moveBefore } from "../shared/order.ts";
import { rowsOf } from "./agents.ts";
import {
  cardIdsIn,
  columns,
  markReopened,
  markReopening,
  placeCard,
  readBoard,
  renumber,
  syncCards,
} from "./board.ts";
import { sitesOf } from "./places.ts";
import { type Db, type KanbanSchema, migrations } from "./schema.ts";

// One handle per pane host: the host runs the migrations on the first call.
const handles = new WeakMap<PaneHostContext, Promise<Db>>();
function database(ctx: PaneHostContext): Promise<Db> {
  const known = handles.get(ctx);
  if (known !== undefined) return known;
  const opened = ctx.openDatabase<KanbanSchema>(migrations);
  handles.set(ctx, opened);
  return opened;
}

function changed(ctx: PaneHostContext): true {
  ctx.publish("agent-kanban.changed", {});
  return true;
}

/** Create the cards the agents pane lists now; only a report from it ever does this. */
async function syncFromAgents(ctx: PaneHostContext): Promise<void> {
  const agents = await ctx.services.get(AGENTS).list();
  const sites = await sitesOf(
    ctx,
    rowsOf(agents).map((agent) => agent.paneId),
  );
  await syncCards(await database(ctx), agents, { sites });
}

export default defineServerPane({
  activate(ctx) {
    // Create the cards of new agents, then tell the open boards to refetch. A state change
    // repaints a badge and moves nothing. Never awaited: `activate` must return before the
    // kernel services exist, so waiting on the agents service here would fail the load.
    const sync = () => {
      syncFromAgents(ctx).then(
        () => changed(ctx),
        (cause: unknown) => {
          ctx.log("error", `sync failed: ${String(cause)}`);
        },
      );
    };
    // The agents pane pushes on every report; the subscription is retried until it exists.
    ctx.services.get(AGENTS).onChange(sync);
    // Agents already listed when this pane starts, or after the agents pane restarts.
    ctx.onServiceResync(sync);
    sync();
  },
  methods: {
    // A pure read: cards are created by `activate`'s sync, never by asking for the board.
    board: async (_params, ctx): Promise<Board> => {
      const agents = await ctx.services.get(AGENTS).list();
      return readBoard(await database(ctx), agents);
    },

    // Put a card in `column`, before `beforeId` or last when it is null: the drag.
    moveCard: method(moveCardParams, async ({ cardId, column, beforeId }, ctx) => {
      const db = await database(ctx);
      await db.transaction().execute((trx) => placeCard(trx, cardId, { column, beforeId }));
      return changed(ctx);
    }),

    // An item can be removed any time; an agent card only once its agent ended. Either way its
    // notes go with it.
    removeCard: method(cardParams, async ({ cardId }, ctx) => {
      const db = await database(ctx);
      const card = await db
        .selectFrom("card")
        .select(["kind"])
        .where("id", "=", cardId)
        .executeTakeFirst();
      if (card === undefined) throw new Error(`No card ${cardId}`);
      if (card.kind === "agent") {
        const agents = await ctx.services.get(AGENTS).list();
        if (rowsOf(agents).some((agent) => agent.id === cardId)) {
          throw new Error("That agent is still running");
        }
      }
      await db.transaction().execute(async (trx) => {
        await trx.deleteFrom("note").where("card_id", "=", cardId).execute();
        await trx.deleteFrom("card").where("id", "=", cardId).execute();
      });
      return changed(ctx);
    }),

    addNote: method(addNoteParams, async ({ cardId, text }, ctx) => {
      const db = await database(ctx);
      const card = await db
        .selectFrom("card")
        .select("id")
        .where("id", "=", cardId)
        .executeTakeFirst();
      if (card === undefined) throw new Error(`No card ${cardId}`);
      await db
        .insertInto("note")
        .values({ id: randomUUID(), card_id: cardId, text, created_at: Date.now() })
        .execute();
      return changed(ctx);
    }),

    removeNote: method(noteParams, async ({ id }, ctx) => {
      const db = await database(ctx);
      await db.deleteFrom("note").where("id", "=", id).execute();
      return changed(ctx);
    }),

    addColumn: method(addColumnParams, async ({ title }, ctx) => {
      const db = await database(ctx);
      const last = await db
        .selectFrom("board_column")
        .select((eb) => eb.fn.max("position").as("position"))
        .executeTakeFirst();
      await db
        .insertInto("board_column")
        .values({ id: randomUUID(), title, position: (last?.position ?? -1) + 1 })
        .execute();
      return changed(ctx);
    }),

    renameColumn: method(renameColumnParams, async ({ id, title }, ctx) => {
      const db = await database(ctx);
      await db.updateTable("board_column").set({ title }).where("id", "=", id).execute();
      return changed(ctx);
    }),

    // The drag on a column's edge; a width outside the limits is clamped, not refused.
    resizeColumn: method(resizeColumnParams, async (params, ctx) => {
      const { id } = params;
      const width = Math.min(COLUMN_WIDTH.max, Math.max(COLUMN_WIDTH.min, params.width));
      const db = await database(ctx);
      await db.updateTable("board_column").set({ width }).where("id", "=", id).execute();
      return changed(ctx);
    }),

    moveColumn: method(moveColumnParams, async ({ id, beforeId }, ctx) => {
      const db = await database(ctx);
      await db.transaction().execute(async (trx) => {
        const order = moveBefore(
          (await columns(trx)).map((column) => column.id),
          id,
          beforeId,
        );
        // Positions are written in list order, one row at a time, inside the transaction.
        for (const [position, columnId] of order.entries()) {
          await trx
            .updateTable("board_column")
            .set({ position })
            .where("id", "=", columnId)
            .execute();
        }
      });
      return changed(ctx);
    }),

    // Deleting a column moves its cards to the column before it (or the one after, for the
    // first); the last column cannot be deleted, so every card always has a home.
    removeColumn: method(columnParams, async ({ id }, ctx) => {
      const db = await database(ctx);
      await db.transaction().execute(async (trx) => {
        const all = await columns(trx);
        const at = all.findIndex((column) => column.id === id);
        if (at < 0) throw new Error(`No column ${id}`);
        const home = all[at === 0 ? 1 : at - 1];
        if (home === undefined) throw new Error("The last column cannot be deleted");
        const moved = await cardIdsIn(trx, id);
        const kept = await cardIdsIn(trx, home.id);
        await renumber(trx, home.id, [...kept, ...moved]);
        await trx.deleteFrom("board_column").where("id", "=", id).execute();
      });
      return changed(ctx);
    }),

    // A new item goes last in its column, and is the user's alone: no agent ever sets it.
    addItem: method(addItemParams, async ({ columnId, title }, ctx) => {
      const db = await database(ctx);
      const column = await db
        .selectFrom("board_column")
        .select("id")
        .where("id", "=", columnId)
        .executeTakeFirst();
      if (column === undefined) throw new Error(`No column ${columnId}`);
      const last = await db
        .selectFrom("card")
        .select((eb) => eb.fn.max("position").as("position"))
        .where("column_id", "=", columnId)
        .executeTakeFirst();
      await db
        .insertInto("card")
        .values({
          id: randomUUID(),
          column_id: columnId,
          position: (last?.position ?? -1) + 1,
          kind: "item",
          title,
          snapshot: null,
        })
        .execute();
      return changed(ctx);
    }),

    // An ended agent card is about to be reopened: a new agent that reports before the reopen links
    // its pane waits for the card instead of getting one of its own.
    reopening: method(reopeningParams, async ({ cardId }, ctx) => {
      const agents = await ctx.services.get(AGENTS).list();
      if (rowsOf(agents).some((agent) => agent.id === cardId)) {
        throw new Error("That agent is still running");
      }
      await markReopening(await database(ctx), cardId, Date.now());
      return changed(ctx);
    }),

    // An ended agent card's pane was reopened as `paneId` (null when it did not open): the agent that
    // reports there takes the card, and a null id only ends the wait.
    reopened: method(reopenParams, async ({ cardId, paneId }, ctx) => {
      const agents = await ctx.services.get(AGENTS).list();
      if (rowsOf(agents).some((agent) => agent.id === cardId)) {
        throw new Error("That agent is still running");
      }
      await markReopened(await database(ctx), cardId, paneId);
      // An agent that reported while the reopen waited takes the card now, or gets its own card.
      await syncFromAgents(ctx);
      return changed(ctx);
    }),

    renameItem: method(renameItemParams, async ({ id, title }, ctx) => {
      const db = await database(ctx);
      const item = await db
        .selectFrom("card")
        .select("kind")
        .where("id", "=", id)
        .executeTakeFirst();
      if (item?.kind !== "item") throw new Error(`No item ${id}`);
      await db.updateTable("card").set({ title }).where("id", "=", id).execute();
      return changed(ctx);
    }),
  },
});
