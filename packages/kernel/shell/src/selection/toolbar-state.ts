import type { CommandMeta, PaneSelection } from "@pane-ade/sdk";

/** Where the toolbar sits, in viewport pixels: just below what is selected. */
export interface ToolbarAnchor {
  left: number;
  top: number;
}

/**
 * What the selection toolbar shows: nothing, the actions for a selection, or the note
 * box of one action. The selection is read when the toolbar opens, because typing a
 * note or pressing a button moves the browser's selection away from the pane.
 */
export type ToolbarState =
  | { kind: "hidden" }
  | {
      kind: "actions";
      paneId: string;
      selection: PaneSelection;
      anchor: ToolbarAnchor;
    }
  | {
      kind: "note";
      paneId: string;
      selection: PaneSelection;
      anchor: ToolbarAnchor;
      commandId: string;
    };

export const HIDDEN: ToolbarState = { kind: "hidden" };

/** The commands that act on a selection, in toolbar order. */
export function selectionCommands(commands: readonly CommandMeta[]): CommandMeta[] {
  return commands
    .filter((command) => command.selection !== undefined)
    .sort((a, b) => (a.selection?.order ?? 0) - (b.selection?.order ?? 0));
}

/** Just below a rectangle, clamped into the viewport so the toolbar never leaves the screen. */
export function anchorBelow(
  rect: { left: number; bottom: number; width: number },
  viewport: { width: number; height: number },
): ToolbarAnchor {
  const margin = 8;
  const left = Math.max(margin, Math.min(rect.left, viewport.width - 240));
  const top = Math.max(margin, Math.min(rect.bottom + margin, viewport.height - 48));
  return { left, top };
}
