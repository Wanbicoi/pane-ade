import { Icon, Input } from "@pane-ade/ui";
import { useState } from "react";
import { type Card, COLUMN_WIDTH, type Column, type Drop } from "../shared/index.ts";
import { shiftTarget } from "../shared/order.ts";
import { CardView } from "./CardView.tsx";
import { ColumnResizer } from "./ColumnResizer.tsx";
import { IconAction } from "./IconAction.tsx";
import type { BoardActions } from "./use-board.ts";

/** What is being dragged, shared by the whole board so a card can cross columns. */
export interface BoardDrag {
  cardId: string | null;
  /** Where a drop would land right now. */
  over: Drop | undefined;
  start: (cardId: string) => void;
  hover: (drop: Drop) => void;
  end: () => void;
}

interface ColumnViewProps {
  column: Column;
  cards: readonly Card[];
  /** Ids of every column in order, to find a card's neighbour column. */
  columnIds: readonly string[];
  /** Ids of the cards that stand for their pane (see `leadCardIds`). */
  leadIds: ReadonlySet<string>;
  actions: BoardActions;
  drag: BoardDrag;
}

export function ColumnView({ column, cards, columnIds, leadIds, actions, drag }: ColumnViewProps) {
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(column.title);
  // The width while a drag is under way; undefined once the saved width has been fetched back.
  const [liveWidth, setLiveWidth] = useState<number | undefined>(undefined);
  const [itemTitle, setItemTitle] = useState("");
  const width = liveWidth ?? column.width ?? COLUMN_WIDTH.default;
  const cardIds = cards.map((card) => card.id);
  const dropBefore = (beforeId: string | null) => {
    if (drag.cardId !== null && drag.cardId !== beforeId) {
      void actions.moveCard(drag.cardId, { column: column.id, beforeId });
    }
    drag.end();
  };
  const shiftColumn = (by: -1 | 1) => {
    const beforeId = shiftTarget(columnIds, column.id, by);
    if (beforeId !== undefined) void actions.moveColumn(column.id, beforeId);
  };
  const at = columnIds.indexOf(column.id);
  return (
    <section
      data-pane-ade-slot="agent-kanban-column"
      style={{ width: `${width}px` }}
      data-drop={drag.cardId !== null && drag.over?.column === column.id ? "column" : undefined}
    >
      <header data-pane-ade-slot="agent-kanban-column-head">
        {renaming ? (
          <Input
            aria-label={`Rename column: ${column.title}`}
            value={draft}
            autoFocus
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => {
              setRenaming(false);
              if (draft.trim() !== "" && draft.trim() !== column.title) {
                void actions.renameColumn(column.id, draft);
              }
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") {
                setDraft(column.title);
                setRenaming(false);
              }
            }}
          />
        ) : (
          <h3 data-pane-ade-slot="agent-kanban-column-title">
            {column.title} ({cards.length})
          </h3>
        )}
        <IconAction
          label={`Move column left: ${column.title}`}
          disabled={at <= 0}
          onPress={() => shiftColumn(-1)}
        >
          ‹
        </IconAction>
        <IconAction
          label={`Move column right: ${column.title}`}
          disabled={at >= columnIds.length - 1}
          onPress={() => shiftColumn(1)}
        >
          ›
        </IconAction>
        <IconAction
          label={`Rename: ${column.title}`}
          onPress={() => {
            setDraft(column.title);
            setRenaming(true);
          }}
        >
          ✎
        </IconAction>
        <IconAction
          label={`Delete column: ${column.title}`}
          disabled={columnIds.length < 2}
          onPress={() => void actions.removeColumn(column.id)}
        >
          <Icon name="x" />
        </IconAction>
      </header>
      <ul
        data-pane-ade-slot="agent-kanban-cards"
        onDragOver={(event) => {
          if (drag.cardId === null) return;
          event.preventDefault();
          drag.hover({ column: column.id, beforeId: null });
        }}
        onDrop={(event) => {
          event.preventDefault();
          dropBefore(null);
        }}
      >
        {cards.map((card) => (
          <CardView
            key={card.id}
            card={card}
            lead={leadIds.has(card.id)}
            drag={{
              dragging: drag.cardId === card.id,
              hovered:
                drag.cardId !== null &&
                drag.over?.column === column.id &&
                drag.over.beforeId === card.id,
              onStart: () => drag.start(card.id),
              onEnd: drag.end,
              onOver: () => {
                if (drag.cardId !== null) drag.hover({ column: column.id, beforeId: card.id });
              },
              onDrop: () => dropBefore(card.id),
            }}
            onShiftColumn={(by) => {
              const next = columnIds[at + by];
              if (next !== undefined) {
                void actions.moveCard(card.id, { column: next, beforeId: null });
              }
            }}
            onShiftRow={(by) => {
              const beforeId = shiftTarget(cardIds, card.id, by);
              if (beforeId !== undefined) {
                void actions.moveCard(card.id, { column: column.id, beforeId });
              }
            }}
            onRemove={() => void actions.removeCard(card.id)}
            onRename={(title) => void actions.renameItem(card.id, title)}
            onReopen={(place) => void actions.reopen(card.id, place)}
            onAddNote={(text) => actions.addNote(card.id, text)}
            onRemoveNote={(id) => void actions.removeNote(id)}
          />
        ))}
      </ul>
      <form
        data-pane-ade-slot="agent-kanban-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (itemTitle.trim() === "") return;
          void actions.addItem(column.id, itemTitle).then(() => setItemTitle(""));
        }}
      >
        <Input
          aria-label={`New item in ${column.title}`}
          value={itemTitle}
          placeholder="Add item"
          onChange={(event) => setItemTitle(event.target.value)}
        />
      </form>
      <ColumnResizer
        title={column.title}
        width={width}
        onResize={setLiveWidth}
        onCommit={(next) =>
          void actions.resizeColumn(column.id, next).then(() => setLiveWidth(undefined))
        }
      />
    </section>
  );
}
