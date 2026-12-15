import type { Pane } from "@pane-ade/core";
import { Icon, useClient, useClientState, usePaneTitle } from "@pane-ade/ui";
import type { ReactElement } from "react";
import { UNKNOWN_PANE_ICON } from "../panes/UnknownPane.tsx";
import { PaneHeaderButton } from "./PaneHeaderButton.tsx";
import { usePaneDrag } from "./pane-drag.ts";
import { chromeItems } from "./pane-header-items.ts";

interface Props {
  pane: Pane;
}

// @unit client.guide-pane-header Draw the shown pane's header in the arrange guide: title and the app's header buttons
// The buttons are the pane header's own (`chromeItems`) except the one that moves the pane to a floating
// window: the guide arranges the workspace and the dock, never a float. The header drags the pane.
export function GuidePaneHeader({ pane }: Props): ReactElement {
  const client = useClient();
  const title = usePaneTitle(pane);
  const view = client.panes[pane.type];
  const maximized = useClientState((s) => s.maximizedId === pane.id);
  const startDrag = usePaneDrag(pane.id);
  const items = chromeItems({
    pane,
    maximized,
    closable: view?.traits?.closable !== false,
    title,
    offerFloat: false,
  });
  return (
    <div data-pane-ade-slot="arrange-header" data-draggable="" onPointerDown={startDrag}>
      <Icon name={view?.icon ?? UNKNOWN_PANE_ICON} />
      <span data-pane-ade-slot="pane-title">{title}</span>
      <div data-pane-ade-slot="pane-actions">
        {items.map((item) => (
          <PaneHeaderButton key={item.id} item={item} />
        ))}
      </div>
    </div>
  );
}
