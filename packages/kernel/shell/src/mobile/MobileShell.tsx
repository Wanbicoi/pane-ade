import { shownPaneId } from "@pane-ade/core/mobile-view";
import { useClient, useClientState } from "@pane-ade/ui";
import {
  ErrorBoundary,
  findPane,
  mobileViewOf,
  paneSurfaceKind,
  phoneWorkspaceId,
} from "@pane-ade/ui/host";
import { type ReactElement, useState } from "react";
import { PaneHost } from "../layout/PaneHost.tsx";
import { InsideMobileView } from "./inside-mobile-view.ts";
import { MobileAllPanes } from "./MobileAllPanes.tsx";
import { MobileDock } from "./MobileDock.tsx";
import { MobileHeader } from "./MobileHeader.tsx";
import { MobileNav } from "./MobileNav.tsx";
import { MobileNotice } from "./MobileNotice.tsx";
import { usePaneGroups } from "./usePaneGroups.ts";

interface Props {
  /** The workspace whose view this is (a preview pane's); the device's own view follows the phone's workspace. */
  workspaceId?: string;
}

// @unit client.mobile-shell Render the mobile view: one pane at a time, the status chips and a bar below
// The view is the workspace's, held by the server and shared by every phone,
// and shows the pane its history points at. The all-panes button opens the full list. A pane type that has not declared
// it works at phone width is shown behind a notice. The server drops panes
// that no longer exist from the view, so it never points at a closed pane.
export function MobileShell({ workspaceId: given }: Props): ReactElement {
  const runtime = useClient();
  const phone = useClientState(phoneWorkspaceId);
  const workspaceId = given ?? phone;
  const view = useClientState((s) => mobileViewOf(s, workspaceId));
  const shown = shownPaneId(view);
  // @call ui.find-pane Look the shown pane up in any scope
  const pane = useClientState((s) => (shown === null ? undefined : findPane(s, shown)));
  // Any pane of the workspace or a float closes from here, and closes on the desktop too; a pane of the
  // dock is shared by every workspace and is not the phone's to close, nor is one on an unknown surface.
  const closable = useClientState((s) => {
    if (shown === null) return false;
    if (pane === undefined) return true;
    const kind = paneSurfaceKind(s.surfaces, pane);
    return kind === "workspace" || kind === "float";
  });
  // @call client.use-pane-groups Every pane the client knows
  const { groups, complete } = usePaneGroups();
  const [listOpen, setListOpen] = useState(false);

  const narrow = pane ? runtime.panes[pane.type]?.traits?.narrow === true : true;

  return (
    <div data-pane-ade-slot="mobile-shell">
      <div data-pane-ade-slot="mobile-body">
        <InsideMobileView value={true}>
          {pane ? (
            <>
              {/* @call client.mobile-notice The dismissible notice for a pane type not tried at phone width */}
              {!narrow && <MobileNotice key={pane.type} paneType={pane.type} />}
              {/* @call client.mobile-header The row above the pane: its relations, title and buttons (the pane header is off) */}
              <MobileHeader pane={pane} closable={closable} />
              <ErrorBoundary label={pane.type}>
                {/* @call client.pane-host Render the pane without its header: the row above it and the dock below carry its controls */}
                <PaneHost paneId={pane.id} header={false} />
              </ErrorBoundary>
            </>
          ) : (
            <div data-pane-ade-slot="mobile-empty">
              <p>
                {shown !== null && !complete
                  ? "Loading…"
                  : "Nothing on screen yet. Pick a pane from the list, or open search."}
              </p>
            </div>
          )}
        </InsideMobileView>
      </div>
      {/* @call client.mobile-dock The status chips above the bar */}
      <MobileDock pane={pane} groups={groups}>
        {/* @call client.mobile-nav Back, forward, all panes and search */}
        <MobileNav workspaceId={workspaceId} view={view} onAll={() => setListOpen(true)} />
      </MobileDock>
      {listOpen && (
        // @call client.mobile-all-panes The full pane list
        <MobileAllPanes shownPaneId={shown} groups={groups} onClose={() => setListOpen(false)} />
      )}
    </div>
  );
}
