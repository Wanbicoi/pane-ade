import type { CommandMeta } from "@pane-ade/sdk";
import { Button, Icon } from "@pane-ade/ui";
import type { ReactElement } from "react";
import { SelectionNote } from "./SelectionNote.tsx";
import type { ToolbarState } from "./toolbar-state.ts";

interface Props {
  /** A phone shows the toolbar as a sheet along the bottom, below the system's own text menu. */
  sheet: boolean;
  state: Exclude<ToolbarState, { kind: "hidden" }>;
  /** The selection actions, in toolbar order. */
  actions: readonly CommandMeta[];
  onChoose(commandId: string): void;
  onSubmit(action: string, note: string): void;
  onCancel(): void;
}

// @unit client.selection-toolbar-view Draw the selection actions, or the note box of one
// A press on the toolbar keeps the pane's selection, so the action gets what
// the user selected.
export function SelectionToolbarView({
  sheet,
  state,
  actions,
  onChoose,
  onSubmit,
  onCancel,
}: Props): ReactElement {
  const place = sheet ? undefined : { left: state.anchor.left, top: state.anchor.top };
  const noteFor =
    state.kind === "note" ? actions.find((command) => command.id === state.commandId) : undefined;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the press handler only keeps the pane's selection; the controls inside are buttons.
    <div
      data-pane-ade-slot="selection-toolbar"
      data-placement={sheet ? "sheet" : "float"}
      role="toolbar"
      aria-label="Selection actions"
      style={place}
      // A press on a button would collapse the selection the toolbar was opened for.
      onMouseDown={(event) => {
        if (!(event.target instanceof HTMLTextAreaElement)) event.preventDefault();
      }}
    >
      {noteFor?.selection?.note ? (
        // @call client.selection-note Write a note for the action
        <SelectionNote
          title={noteFor.selection.label ?? noteFor.title}
          cite={state.selection.cite}
          placeholder={noteFor.selection.note.placeholder}
          actions={noteFor.selection.note.actions}
          onSubmit={onSubmit}
          onCancel={onCancel}
        />
      ) : (
        actions.map((command) => (
          <Button
            key={command.id}
            variant="ghost"
            size="xs"
            title={command.title}
            onClick={() => onChoose(command.id)}
          >
            {command.selection?.icon !== undefined && <Icon name={command.selection.icon} />}
            <span>{command.selection?.label ?? command.title}</span>
          </Button>
        ))
      )}
    </div>
  );
}
