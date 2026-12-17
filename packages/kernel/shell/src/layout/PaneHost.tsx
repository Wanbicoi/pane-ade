import {
  clientState,
  Icon,
  type Pane,
  useClient,
  useClientState,
  usePaneHeader,
  usePaneStatus,
} from "@pane-ade/ui";
import { ErrorBoundary, findPane } from "@pane-ade/ui/host";
import type { ReactElement, ReactNode } from "react";
import { UNKNOWN_PANE_ICON, UnknownPane } from "../panes/UnknownPane.tsx";
import { PaneHeaderActions } from "./PaneHeaderActions.tsx";
import { PaneRelations } from "./PaneRelations.tsx";
import { dragSourcePanes, layoutRoots, usePaneDrag } from "./pane-drag.ts";
import { panePanelId } from "./tab-nav.ts";

// @unit client.pane-body Render a pane body
function PaneBody({ pane }: { pane: Pane }) {
  const View = useClient().panes[pane.type]?.View;
  // Keyed by pane id: two panes of one type in a stack are two views, not one view
  // handed new props, so a pane's local state never carries over to its neighbour.
  return View ? <View key={pane.id} pane={pane} /> : <UnknownPane type={pane.type} />;
}

interface PaneBodyFrameProps {
  children: ReactNode;
}

// @unit client.pane-body-frame Hide every pane body while a split or dock drag resizes the layout
// The subscription lives here, not in PaneChrome, so only this wrapper re-renders on the flip.
function PaneBodyFrame({ children }: PaneBodyFrameProps) {
  const resizing = useClientState((s) => s.layoutResizing);
  return (
    <div data-pane-ade-slot="pane-body" data-resizing={resizing ? "true" : undefined}>
      {children}
    </div>
  );
}

// @unit client.pane-host Render pane chrome (headless)
// Looks the pane up and renders its chrome; the status badge in the
// header comes from whichever pane reports a status for the pane. A
// `tiled` host (one in the center split tree) can be dragged by its header; the arrange guide
// draws where it can land.
export function PaneHost({
  paneId,
  tiled = false,
  tabId,
  header = true,
}: {
  paneId: string;
  tiled?: boolean;
  tabId?: string;
  /**
   * NOTE: False when the host around it shows the title and actions itself (the mobile
   * view). A switch rather than a composed body because the host div, its focus
   * handling and its drop zones must stay the same element either way.
   */
  header?: boolean;
}): ReactElement | null {
  // @call ui.find-pane Look the pane up in any scope the client holds
  const pane = useClientState((s) => findPane(s, paneId));
  return pane ? <PaneChrome pane={pane} tiled={tiled} tabId={tabId} header={header} /> : null;
}

// @unit client.pane-chrome Render a pane's header, body and drop guides
function PaneChrome({
  pane,
  tiled,
  tabId,
  header,
}: {
  pane: Pane;
  tiled: boolean;
  tabId: string | undefined;
  header: boolean;
}) {
  const paneId = pane.id;
  const focusedPaneId = useClientState((s) => s.focusedPaneId);
  const maximized = useClientState((s) => s.maximizedId === paneId);
  const status = usePaneStatus(pane);
  // A dragged layout tab shows every one of its panes as the source.
  const dragging = useClientState(
    (s) => s.paneDrag !== null && dragSourcePanes(s.paneDrag, layoutRoots(s)).includes(paneId),
  );
  const startDrag = usePaneDrag(paneId, { enabled: tiled });

  const runtime = useClient();
  const view = runtime.panes[pane.type];
  const icon = view?.icon ?? UNKNOWN_PANE_ICON;
  const paneHeader = usePaneHeader(pane);
  const title = paneHeader.title;
  const headerless = !header || view?.traits?.headerless === true;
  const closable = view?.traits?.closable !== false;
  // A fit pane (the bar) is alone on its dock side, so nothing drops on it. It is chrome, not work:
  // a click there leaves the work focus on the pane before it, so a command run from the bar's
  // buttons still acts on that pane.
  const fit = view?.traits?.fixedSize === "fit";

  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role is a tabpanel when a tab controls this host and a group otherwise; both support a label reference.
    <div
      data-pane-ade-slot="pane-host"
      data-pane-host={pane.id}
      aria-current={focusedPaneId === pane.id || undefined}
      data-maximized={maximized}
      data-headerless={headerless || undefined}
      data-dragging={dragging || undefined}
      id={tabId ? panePanelId(pane.id) : undefined}
      role={tabId ? "tabpanel" : "group"}
      aria-labelledby={tabId}
      aria-label={tabId ? undefined : `${pane.type} pane`}
      onFocus={() => clientState().focus(fit ? null : pane.id)}
      tabIndex={-1}
    >
      {!headerless && (
        <div
          data-pane-ade-slot="pane-header"
          data-draggable={tiled || undefined}
          onPointerDown={startDrag}
        >
          <Icon name={icon} />
          <span data-pane-ade-slot="pane-title" title={paneHeader.hint}>
            {title}
          </span>
          {/* @call client.pane-relations Show the pane this one was opened by, and the panes it opened */}
          <PaneRelations pane={pane} />
          {status?.badge}
          {/* @call client.pane-header-actions The pane's buttons, inline or behind the ... menu */}
          <PaneHeaderActions
            pane={pane}
            maximized={maximized}
            closable={closable}
            title={title}
            paneActions={paneHeader.actions ?? []}
          />
        </div>
      )}
      {/* The body guides render inside the body, so they never cover the header. */}
      <PaneBodyFrame>
        <ErrorBoundary label={pane.type}>
          <PaneBody pane={pane} />
        </ErrorBoundary>
      </PaneBodyFrame>
    </div>
  );
}
