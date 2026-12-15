import { type Pane, usePaneHeader } from "@pane-ade/ui";
import { duplicateMobilePane } from "@pane-ade/ui/host";
import type { ReactElement } from "react";
import { PaneHeaderActions } from "../layout/PaneHeaderActions.tsx";
import { PaneRelations } from "../layout/PaneRelations.tsx";

interface Props {
  /** The pane on screen. */
  pane: Pane;
  /** Whether the pane may be closed from here (any pane of the workspace, not a dock pane). */
  closable: boolean;
}

// @unit client.mobile-header Render the row above the pane: its relations and title on the left, its buttons inline or in a `...` menu on the right
// The phone view has no pane header, so the row stands in for it. Its buttons are the desktop
// header's shared row, so they split and collapse the same way. A duplicate is a plain copy of the
// pane's type and config, created as a silent tab of the workspace and shown at once, because the
// phone has no tab layout to place it in.
export function MobileHeader({ pane, closable }: Props): ReactElement {
  const paneHeader = usePaneHeader(pane);
  const title = paneHeader.title;
  // @call ui.duplicate-mobile-pane Show a plain copy of the pane
  const duplicate = () => duplicateMobilePane(pane);

  return (
    <div data-pane-ade-slot="mobile-header">
      {/* @call client.pane-relations The pane's arrow back and its opened panes */}
      <PaneRelations pane={pane} />
      <span data-pane-ade-slot="pane-title">{title}</span>
      <div data-pane-ade-slot="mobile-header-actions">
        {/* @call client.pane-header-actions The buttons, shared with the desktop header */}
        <PaneHeaderActions
          pane={pane}
          closable={closable}
          title={title}
          paneActions={paneHeader.actions ?? []}
          duplicate={duplicate}
          placement="phone"
        />
      </div>
    </div>
  );
}
