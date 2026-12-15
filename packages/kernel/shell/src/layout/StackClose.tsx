import { Button, Icon } from "@pane-ade/ui";
import type { ReactElement } from "react";

interface Props {
  onClose: () => void;
  /** A left or right strip labels its buttons, as StackMaximize does. */
  vertical: boolean;
}

// @unit client.stack-close Close the whole tab group from the strip's end, after the maximize button
// One button for the whole strip, so each tab carries no close control of its own. It closes every
// tab of the group, layout tabs included, and shows only while the group has a closable pane.
export function StackClose({ onClose, vertical }: Props): ReactElement {
  return (
    <span data-pane-ade-slot="stack-close">
      <Button
        variant="ghost"
        size={vertical ? "xs" : "icon"}
        title="Close tab group"
        aria-label="Close tab group"
        onClick={onClose}
      >
        <Icon name="x" />
        {vertical && "Close"}
      </Button>
    </span>
  );
}
