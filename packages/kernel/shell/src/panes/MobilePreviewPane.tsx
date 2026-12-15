import { type Pane, useFileWorkspaceId } from "@pane-ade/ui";
import { type ReactElement, useContext } from "react";
import { InsideMobileView } from "../mobile/inside-mobile-view.ts";
import { MobileShell } from "../mobile/MobileShell.tsx";

interface Props {
  pane: Pane;
}

// @unit client.mobile-preview-pane Show the workspace's mobile view in a phone-sized frame on the desktop (headless)
// The same shell the phone renders, over the same view the server holds for
// the pane's workspace, so the desktop sees what the phones see and what it
// does there, they see too. Shown inside a mobile view (a phone picked it, or a
// view saved before this check), it says so instead of drawing that view inside
// itself without end.
export function MobilePreviewPane({ pane }: Props): ReactElement {
  const nested = useContext(InsideMobileView);
  const workspaceId = useFileWorkspaceId(pane);
  if (nested) {
    return (
      <p data-pane-ade-slot="mobile-notice">
        This is the mobile preview; it shows this view on the desktop and cannot show it here.
      </p>
    );
  }
  return (
    <div data-pane-ade-slot="mobile-preview">
      <div data-pane-ade-slot="mobile-preview-frame">
        {/* @call client.mobile-shell Render the mobile view for this workspace */}
        <MobileShell workspaceId={workspaceId ?? undefined} />
      </div>
    </div>
  );
}
