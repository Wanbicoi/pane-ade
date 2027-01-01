import { PaneAdeError } from "./errors.ts";

export type CommandGroup = string;

/*
 * NOTE: Where the default bar shows a command. The bar pane owns the bar, its
 * regions and its menus; this is the placement hint a command publishes, so
 * removing the pane removes its button without the bar naming an id.
 */
export interface CommandBarPlacement {
  side: "left" | "center" | "right";
  /** The bar it belongs to; left out, the desktop bar. `mobile` is the row of the mobile view, with the same three sides. */
  view?: "mobile";
  /** Order within the region; lower comes first. */
  order?: number;
  /** Button or menu-item label; defaults to the command title. */
  label?: string;
  /** Icon name; a button without one shows its label. */
  icon?: string;
  /** Id of a bar-owned menu to place the command in instead of a button. */
  menu?: string;
  separatorBefore?: boolean;
}

/*
 * A command that acts on the text selected in a pane. The shell shows it in the
 * selection toolbar, and a key binding for it opens that toolbar on the focused
 * pane's selection. Its handler receives `SelectionActionArgs`.
 */
export interface CommandSelectionPlacement {
  /** Order in the toolbar; lower comes first. */
  order?: number;
  /** Button label; defaults to the command title. */
  label?: string;
  /** Icon name shown before the label. */
  icon?: string;
  /**
   * Ask for a note first: the toolbar shows a text box with one button per action, and
   * the handler receives the note and the action's id. An action may send an empty note.
   */
  note?: {
    placeholder?: string;
    actions: readonly { id: string; label: string }[];
  };
}

export interface CommandMeta {
  id: string;
  title: string;
  group: CommandGroup;
  keywords?: string[];
  toolbar?: "palette";
  /** Where the default bar shows it; a list puts it in several regions (the desktop's and the mobile view's). */
  bar?: CommandBarPlacement | readonly CommandBarPlacement[];
  selection?: CommandSelectionPlacement;
}

// TODO: why do we need these registry helper inside shard/core?
export type CommandValidator = (id: string, args: Record<string, unknown> | undefined) => void;

export interface CommandRegistry {
  readonly commands: readonly CommandMeta[];
  isCommandId(id: string): boolean;
  validateArgs(id: string, args: Record<string, unknown> | undefined): void;
}

// @unit core.create-command-registry Compose command declarations and validators
// Rejects duplicate ids at composition time.
export function createCommandRegistry(
  commands: readonly CommandMeta[],
  validators: Readonly<Record<string, CommandValidator>> = {},
): CommandRegistry {
  const byId = new Set<string>();
  for (const command of commands) {
    if (byId.has(command.id)) {
      throw new PaneAdeError(`duplicate command id "${command.id}" in the command registry`);
    }
    byId.add(command.id);
  }
  return {
    commands,
    isCommandId: (id) => byId.has(id),
    validateArgs: (id, args) => validators[id]?.(id, args),
  };
}
