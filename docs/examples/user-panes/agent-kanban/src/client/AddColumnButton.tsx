import { Button, Icon } from "@pane-ade/ui";
import type { ReactElement } from "react";

export interface AddColumnButtonProps {
  readonly onAdd: () => void;
}

/** A narrow button after the last column; the board sizes it to the columns' height. */
export function AddColumnButton({ onAdd }: AddColumnButtonProps): ReactElement {
  // The wrapper carries the pane's slot; the Button keeps its own `button` slot so the theme styles it.
  return (
    <div data-pane-ade-slot="agent-kanban-add-column">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Add column"
        title="Add column"
        onClick={onAdd}
      >
        <Icon name="plus" />
      </Button>
    </div>
  );
}
