import { Icon, Input, ListItem, ListItemButton, useClientState, workbench } from "@pane-ade/ui";
import { useState } from "react";
import type { Card, CardState, Place } from "../shared/index.ts";
import { IconAction } from "./IconAction.tsx";

// The same icons as a row of the agents pane, so a card reads like one. A pane may
// not import another pane's code (docs/placement.md), so the two tables are repeated here.
const STATE_ICON: Record<CardState, string> = {
  working: "loader-circle",
  blocked: "triangle-alert",
  done: "circle-check",
  error: "circle-x",
  idle: "circle",
};

/** What a card needs to take part in a drag: whether it is dragged or hovered, and the events. */
export interface CardDrag {
  dragging: boolean;
  hovered: boolean;
  onStart: () => void;
  onEnd: () => void;
  onOver: () => void;
  onDrop: () => void;
}

interface CardViewProps {
  card: Card;
  /**
   * The card that stands for its pane: only it is highlighted while the pane has focus. A card
   * never carries `data-sub`, which the app styles as hidden: a hidden card would still hold a
   * column and notes.
   */
  lead: boolean;
  drag: CardDrag;
  /** Move to the neighbouring column (-1 left, 1 right): the keyboard way to rearrange. */
  onShiftColumn: (by: -1 | 1) => void;
  /** Move one place up or down inside the column. */
  onShiftRow: (by: -1 | 1) => void;
  onRemove: () => void;
  /** Rename an item (only called for an item). */
  onRename: (title: string) => void;
  /** Reopen an ended agent card's pane (only called when the card has a place). */
  onReopen: (place: Place) => void;
  onAddNote: (text: string) => Promise<void>;
  onRemoveNote: (id: string) => void;
}

function keyShift(key: string): { column?: -1 | 1; row?: -1 | 1 } | undefined {
  if (key === "ArrowLeft") return { column: -1 };
  if (key === "ArrowRight") return { column: 1 };
  if (key === "ArrowUp") return { row: -1 };
  if (key === "ArrowDown") return { row: 1 };
  return undefined;
}

/** One card: an agent drawn like a row of the agents pane, or an item the user typed. */
export function CardView({
  card,
  lead,
  drag,
  onShiftColumn,
  onShiftRow,
  onRemove,
  onRename,
  onReopen,
  onAddNote,
  onRemoveNote,
}: CardViewProps) {
  const focusedPaneId = useClientState((s) => s.focusedPaneId);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  // An agent's first report may come before it names its app: a generic name, never its raw id.
  const name = card.title !== null && card.title !== "" ? card.title : (card.app ?? "Agent");
  // A card can be reopened once its agent has ended, if its pane's place was kept.
  const reopenable = card.ended && card.place !== null;
  const submitRename = () => {
    setRenaming(false);
    const next = titleDraft.trim();
    if (next !== "" && next !== card.title) onRename(next);
  };
  const submitNote = () => {
    if (draft.trim() === "") return;
    void onAddNote(draft).then(() => {
      setDraft("");
      setAdding(false);
    });
  };
  return (
    <ListItem
      data-card=""
      data-state={card.state}
      data-ended={card.ended || undefined}
      data-dragging={drag.dragging || undefined}
      data-drop={drag.hovered ? "before" : undefined}
      active={lead && card.paneId === focusedPaneId}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", card.id);
        drag.onStart();
      }}
      onDragEnd={drag.onEnd}
      onDragOver={(event) => {
        event.preventDefault();
        drag.onOver();
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        drag.onDrop();
      }}
    >
      <ListItemButton
        // An ended card with nowhere to reopen has no pane to show but can still be moved, so it
        // stays focusable.
        aria-disabled={(card.ended && !reopenable) || undefined}
        title={reopenable ? "Reopen the agent pane" : "Alt+arrows move the card"}
        onClick={() => {
          if (card.item) return;
          if (card.place !== null && card.ended) onReopen(card.place);
          else if (!card.ended && card.paneId !== null) workbench.focusPane(card.paneId);
        }}
        onKeyDown={(event) => {
          const shift = event.altKey ? keyShift(event.key) : undefined;
          if (shift === undefined) return;
          if (shift.column !== undefined) onShiftColumn(shift.column);
          if (shift.row !== undefined) onShiftRow(shift.row);
          event.preventDefault();
        }}
      >
        {card.state !== null ? (
          <Icon
            name={STATE_ICON[card.state]}
            data-pane-ade-slot="state-icon"
            data-state={card.state}
            aria-label={card.state}
          />
        ) : null}
        <div data-pane-ade-slot="agent-main">
          <div data-pane-ade-slot="agent-head">
            {renaming ? (
              <Input
                aria-label={`Rename item: ${name}`}
                value={titleDraft}
                autoFocus
                onChange={(event) => setTitleDraft(event.target.value)}
                onBlur={submitRename}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                  if (event.key === "Escape") setRenaming(false);
                }}
              />
            ) : (
              <span data-pane-ade-slot="agent-title" title={name}>
                {name}
              </span>
            )}
          </div>
        </div>
      </ListItemButton>
      {card.item ? (
        <IconAction
          label={`Rename: ${name}`}
          onPress={() => {
            setTitleDraft(name);
            setRenaming(true);
          }}
        >
          ✎
        </IconAction>
      ) : null}
      <IconAction label={`Add note: ${name}`} pressed={adding} onPress={() => setAdding(!adding)}>
        <Icon name="sticky-note" />
      </IconAction>
      {card.ended || card.item ? (
        <IconAction label={`Remove: ${name}`} onPress={onRemove}>
          <Icon name="x" />
        </IconAction>
      ) : null}
      {card.notes.length === 0 && !adding ? null : (
        <ul data-pane-ade-slot="agent-kanban-notes">
          {card.notes.map((note) => (
            <li key={note.id} data-pane-ade-slot="agent-kanban-note">
              <span>{note.text}</span>
              <IconAction label={`Delete note: ${note.text}`} onPress={() => onRemoveNote(note.id)}>
                <Icon name="x" />
              </IconAction>
            </li>
          ))}
          {adding ? (
            <li data-pane-ade-slot="agent-kanban-note-form">
              <Input
                aria-label="New note"
                value={draft}
                placeholder="Note"
                autoFocus
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") submitNote();
                  if (event.key === "Escape") setAdding(false);
                }}
              />
            </li>
          ) : null}
        </ul>
      )}
    </ListItem>
  );
}
