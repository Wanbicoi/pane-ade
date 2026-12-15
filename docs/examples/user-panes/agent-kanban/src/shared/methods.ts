import { z } from "@pane-ade/sdk/server";
import { agentKindSchema, cardStateSchema, placeSchema } from "./record.ts";

/*
 * One schema per server method. The host checks every call against this map before it reaches
 * the pane's process, the server reuses the params to type its handlers, and the client imports
 * `typeof methods` (type only) to type `paneClient`. Ids are plain strings the board itself
 * handed out.
 */
const text = (what: string) => z.string().trim().min(1, `${what} cannot be empty`);

export const moveCardParams = z.object({
  cardId: z.string(),
  column: z.string(),
  beforeId: z.string().nullable(),
});
export const cardParams = z.object({ cardId: z.string() });
export const addNoteParams = z.object({ cardId: z.string(), text: text("A note") });
export const noteParams = z.object({ id: z.string() });

export const addColumnParams = z.object({ title: text("A column title") });
export const renameColumnParams = z.object({ id: z.string(), title: text("A column title") });
export const resizeColumnParams = z.object({ id: z.string(), width: z.number().int() });
export const moveColumnParams = z.object({ id: z.string(), beforeId: z.string().nullable() });
export const columnParams = z.object({ id: z.string() });

/** A reopen is linked to `paneId` once its pane opens; null cancels it when the pane did not open. */
export const reopenParams = z.object({ cardId: z.string(), paneId: z.string().nullable() });
export const reopeningParams = z.object({ cardId: z.string() });
export const addItemParams = z.object({ columnId: z.string(), title: text("An item") });
export const renameItemParams = z.object({ id: z.string(), title: text("An item") });

// The board as `board` returns it; it mirrors `Board` in `./index.ts`.
const boardResult = z.object({
  columns: z.array(z.object({ id: z.string(), title: z.string(), width: z.number().nullable() })),
  cards: z.array(
    z.object({
      id: z.string(),
      item: z.boolean(),
      column: z.string(),
      title: z.string().nullable(),
      paneId: z.string().nullable(),
      recordId: z.string().nullable(),
      app: z.string().nullable(),
      kind: agentKindSchema.nullable(),
      progress: z.number().nullable(),
      state: cardStateSchema.nullable(),
      place: placeSchema.nullable(),
      workspaceId: z.string().nullable(),
      ended: z.boolean(),
      notes: z.array(z.object({ id: z.string(), text: z.string() })),
    }),
  ),
});

export const methods = {
  board: { result: boardResult },
  moveCard: { params: moveCardParams, result: z.boolean() },
  removeCard: { params: cardParams, result: z.boolean() },
  addNote: { params: addNoteParams, result: z.boolean() },
  removeNote: { params: noteParams, result: z.boolean() },
  addColumn: { params: addColumnParams, result: z.boolean() },
  renameColumn: { params: renameColumnParams, result: z.boolean() },
  resizeColumn: { params: resizeColumnParams, result: z.boolean() },
  moveColumn: { params: moveColumnParams, result: z.boolean() },
  removeColumn: { params: columnParams, result: z.boolean() },
  addItem: { params: addItemParams, result: z.boolean() },
  reopening: { params: reopeningParams, result: z.boolean() },
  reopened: { params: reopenParams, result: z.boolean() },
  renameItem: { params: renameItemParams, result: z.boolean() },
};
