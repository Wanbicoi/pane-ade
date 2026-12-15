import { Button, clientState, Icon } from "@pane-ade/ui";
import type { ReactElement } from "react";

interface Props {
  targetId: string;
  maximized: boolean;
  /** A left or right strip labels its buttons: a narrow column has no room for icons alone. */
  vertical: boolean;
}

// @unit client.stack-maximize Maximize the active tab's whole content from the tab strip's end
// One button for the whole tab: a pane tab maximizes its pane, a layout tab keeps every pane and
// nested layout inside it. It stays in the strip, so the maximized view keeps its restore.
export function StackMaximize({ targetId, maximized, vertical }: Props): ReactElement {
  const label = maximized ? "Restore tab" : "Maximize tab";
  // The slot sits on a wrapper: a slot set on the Button would replace its own, and the themes style that.
  return (
    <span data-pane-ade-slot="stack-maximize" data-maximized={maximized || undefined}>
      <Button
        variant="ghost"
        size={vertical ? "xs" : "icon"}
        title={label}
        aria-label={label}
        aria-pressed={maximized}
        onClick={() => clientState().toggleMax(targetId)}
      >
        <Icon name={maximized ? "minimize-2" : "maximize-2"} />
        {vertical && (maximized ? "Restore" : "Maximize")}
      </Button>
    </span>
  );
}
