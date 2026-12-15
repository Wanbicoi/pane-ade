import { paneClient, reportError, workbench } from "@pane-ade/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Board, Drop, Place } from "../shared/index.ts";
import type { methods } from "../shared/methods.ts";
import { subscribeChanges } from "./change-bus.ts";

const PANE = "agent-kanban";

// Calls are typed by the schemas the pane declares in `shared/methods.ts` (a type-only import).
const api = paneClient<typeof methods>(PANE);

const reportFailure = (cause: unknown): void => {
  reportError(cause, { source: PANE });
};

/** The manual actions that change the board; each resolves once the board has refetched. */
export interface BoardActions {
  moveCard(cardId: string, drop: Drop): Promise<void>;
  removeCard(cardId: string): Promise<void>;
  addNote(cardId: string, text: string): Promise<void>;
  removeNote(id: string): Promise<void>;
  addColumn(title: string): Promise<void>;
  renameColumn(id: string, title: string): Promise<void>;
  moveColumn(id: string, beforeId: string | null): Promise<void>;
  resizeColumn(id: string, width: number): Promise<void>;
  removeColumn(id: string): Promise<void>;
  addItem(columnId: string, title: string): Promise<void>;
  renameItem(id: string, title: string): Promise<void>;
  /** Reopen the pane an ended agent card ran in, and let its agent take the card once it reports. */
  reopen(cardId: string, place: Place): Promise<void>;
}

export interface BoardState extends BoardActions {
  /** Undefined until the first fetch answers. */
  board: Board | undefined;
}

/** The board, kept current by the push, plus the manual actions that change it. */
export function useBoard(): BoardState {
  const [board, setBoard] = useState<Board | undefined>(undefined);
  // Only the latest fetch may write, and none after unmount.
  const latestFetch = useRef(0);

  const refresh = useCallback(() => {
    latestFetch.current += 1;
    const thisFetch = latestFetch.current;
    api.call("board").then((next) => {
      if (latestFetch.current === thisFetch) setBoard(next);
    }, reportFailure);
  }, []);

  useEffect(() => {
    refresh();
    const unsubscribe = subscribeChanges(refresh);
    return () => {
      latestFetch.current = -1;
      unsubscribe();
    };
  }, [refresh]);

  // Every write refetches the board once it lands; a refusal is reported, never thrown.
  const refetched = useCallback(
    (done: Promise<unknown>) => done.then(refresh, reportFailure),
    [refresh],
  );

  return {
    board,
    moveCard: (cardId, drop) => refetched(api.call("moveCard", { cardId, ...drop })),
    removeCard: (cardId) => refetched(api.call("removeCard", { cardId })),
    addNote: (cardId, text) => refetched(api.call("addNote", { cardId, text })),
    removeNote: (id) => refetched(api.call("removeNote", { id })),
    addColumn: (title) => refetched(api.call("addColumn", { title })),
    renameColumn: (id, title) => refetched(api.call("renameColumn", { id, title })),
    moveColumn: (id, beforeId) => refetched(api.call("moveColumn", { id, beforeId })),
    resizeColumn: (id, width) => refetched(api.call("resizeColumn", { id, width })),
    removeColumn: (id) => refetched(api.call("removeColumn", { id })),
    addItem: (columnId, title) => refetched(api.call("addItem", { columnId, title })),
    renameItem: (id, title) => refetched(api.call("renameItem", { id, title })),
    // The card is marked first, so an agent that reports in the new pane before the link waits for
    // the card; a pane that does not open cancels the wait.
    reopen: (cardId, place) =>
      api.call("reopening", { cardId }).then(() => {
        const cancel = () => refetched(api.call("reopened", { cardId, paneId: null }));
        return workbench
          .open({ target: { kind: "pane", type: place.type, config: place.config }, inline: true })
          .then(
            (opened) => {
              if (!opened.ok || opened.paneId === null) {
                reportFailure(new Error(`could not reopen the ${place.type} pane`));
                return cancel();
              }
              return refetched(api.call("reopened", { cardId, paneId: opened.paneId }));
            },
            (cause: unknown) => {
              reportFailure(cause);
              return cancel();
            },
          );
      }, reportFailure),
  };
}
