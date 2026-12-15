import { reportError, useClientState } from "@pane-ade/ui";
import { useState } from "react";
import type { Drop } from "../shared/index.ts";
import { AddColumnButton } from "./AddColumnButton.tsx";
import { type BoardDrag, ColumnView } from "./ColumnView.tsx";
import { leadCardIds } from "./lead.ts";
import { useBoard } from "./use-board.ts";
import { WorkspaceFilter } from "./WorkspaceFilter.tsx";
import { showsCard } from "./workspace-filter.ts";

/** The title a column gets when it is added; the user renames it with the pencil. */
const NEW_COLUMN_TITLE = "New Column";

export function BoardView() {
  const { board, ...actions } = useBoard();
  const workspaces = useClientState((s) => s.workspaces);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<Drop | undefined>(undefined);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  if (board === undefined) return <p data-pane-ade-slot="agent-kanban-loading">…</p>;
  // Only workspaces that still exist filter; none left means every card shows.
  const known = new Set(workspaces.map((workspace) => workspace.id));
  const active = new Set([...chosen].filter((id) => known.has(id)));
  const drag: BoardDrag = {
    cardId: dragId,
    over,
    start: setDragId,
    hover: setOver,
    end: () => {
      setDragId(null);
      setOver(undefined);
    },
  };
  const columnIds = board.columns.map((column) => column.id);
  const leadIds = leadCardIds(board.cards);
  return (
    <div data-pane-ade-slot="agent-kanban">
      <WorkspaceFilter workspaces={workspaces} chosen={active} onChange={setChosen} />
      <div data-pane-ade-slot="agent-kanban-columns">
        {board.columns.map((column) => (
          <ColumnView
            key={column.id}
            column={column}
            cards={board.cards.filter(
              (card) => card.column === column.id && showsCard(card, active),
            )}
            columnIds={columnIds}
            leadIds={leadIds}
            actions={actions}
            drag={drag}
          />
        ))}
        <AddColumnButton
          onAdd={() =>
            void actions
              .addColumn(NEW_COLUMN_TITLE)
              .catch((cause: unknown) => reportError(cause, { source: "agent-kanban" }))
          }
        />
      </div>
      {board.cards.length === 0 ? (
        <p data-pane-ade-slot="agent-kanban-empty">
          No cards yet. Agents appear here when they report; add your own item in any column.
        </p>
      ) : null}
    </div>
  );
}
