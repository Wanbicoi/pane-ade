import { CONTRACT_VERSION, emptyPaneDefinition, type PaneManifest } from "@pane-ade/sdk";
import type { CardState, Place } from "./record.ts";

export type { CardState, PaneSite, Place, Snapshot } from "./record.ts";

/** One column of the board. The user names, orders and deletes columns. */
export interface Column {
  readonly id: string;
  readonly title: string;
  /** Width in pixels the user dragged it to, or null for `COLUMN_WIDTH.default`. */
  readonly width: number | null;
}

/** The widths a column may take, in pixels. */
export const COLUMN_WIDTH = { min: 160, max: 800, default: 240 } as const;

/** Where a drop lands: in `column`, before the card `beforeId`, or last when it is null. */
export interface Drop {
  readonly column: string;
  readonly beforeId: string | null;
}

/** A note the user attached to a card. */
export interface Note {
  readonly id: string;
  readonly text: string;
}

/**
 * One card. An agent card is one row of the agents pane; an item is a card the user added by
 * hand (`item`), with a title and no agent. `column` is the user's: nothing about an agent's
 * state ever changes it. `ended` is true once an agent card's agent is no longer listed; its
 * report fields are then the last the board saw. Items never end.
 */
export interface Card {
  /** The agent's record id (`<paneId>:<recordId>`) for an agent card, a uuid for an item. */
  readonly id: string;
  readonly item: boolean;
  readonly column: string;
  /** An item's text, or an agent card's session title. */
  readonly title: string | null;
  readonly paneId: string | null;
  readonly recordId: string | null;
  readonly app: string | null;
  readonly kind: "permission" | "question" | "auth" | null;
  readonly progress: number | null;
  readonly state: CardState | null;
  readonly place: Place | null;
  /** The workspace the agent's pane was in when it last reported; null for an item or an unknown pane. */
  readonly workspaceId: string | null;
  readonly ended: boolean;
  readonly notes: readonly Note[];
}

export interface Board {
  readonly columns: readonly Column[];
  /** Every card in board order: by column order, then by its position in the column. */
  readonly cards: readonly Card[];
}

export const manifest = {
  id: "agent-kanban",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: {
    "agent-kanban": emptyPaneDefinition("agent-kanban", { singleton: true }),
  },
  commands: [
    {
      id: "pane.newAgentKanban",
      title: "New agent kanban pane",
      group: "pane",
      keywords: ["agents", "kanban", "board"],
    },
  ],
} as const satisfies PaneManifest;
