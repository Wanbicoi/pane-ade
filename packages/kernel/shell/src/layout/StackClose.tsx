import { Button, Icon } from "@pane-ade/ui";
import type { ReactElement } from "react";

interface Props {
  onClose: () => void;
  /** A left or right strip labels its buttons, as StackMaximize does. */
  vertical: boolean;
}

// @unit client.stack-close Close the whole tab group from the strip's end, after the maximize button
// One button for the whole strip: it closes every tab of the group, layout tabs included, and shows
// only while the group has a closable pane. Each tab has its own close control (`TabLabel`).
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
