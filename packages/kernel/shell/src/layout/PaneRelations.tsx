import {
  Button,
  Icon,
  type Pane,
  useClient,
  useClientState,
  usePaneStatus,
  usePaneTitle,
  workbench,
} from "@pane-ade/ui";
import { findPane } from "@pane-ade/ui/host";
import type { ReactElement } from "react";
import { UNKNOWN_PANE_ICON } from "../panes/UnknownPane.tsx";

interface Props {
  /** The pane whose header (or mobile row) shows the relations. */
  pane: Pane;
}

// @unit client.pane-relations Show the pane this one was opened by, and the panes it opened, by icon
// A pane an open request made shows an arrow back to the pane that made it, and a pane
// with requested children lists each one as an icon. A click brings the pane forward. Nothing
// renders for a pane with neither, so the header stays as it was.
export function PaneRelations({ pane }: Props): ReactElement | null {
  // @call client.pane-opener Find the pane an open request made this one from
  const opener = useOpener(pane);
  // @call client.pane-children List the panes this one opened
  const children = useChildren(pane.id);
  if (!opener && children.length === 0) return null;
  return (
    <div data-pane-ade-slot="pane-relations">
      {/* @call client.opened-by-button Show the opening pane as an icon button */}
      {opener && <OpenerButton opener={opener} />}
      {/* @call client.children-chips Show each pane this one opened, by icon */}
      {children.map((child) => (
        <ChildButton key={child.id} child={child} />
      ))}
    </div>
  );
}

// @unit client.pane-opener Find the pane this one was opened from
// Nothing when it was opened from none, or when the opener has closed.
function useOpener(pane: Pane): Pane | undefined {
  return useClientState((s) =>
    pane.openedBy !== undefined ? findPane(s, pane.openedBy) : undefined,
  );
}

// @unit client.pane-children Find the panes opened from one pane, in every scope
// Reads the store's pane lists and filters them here; the header re-renders when any of them changes.
// The active workspace's panes appear both in `panes` and in `panesByWorkspace`, so a pane is kept once.
function useChildren(paneId: string): Pane[] {
  const panes = useClientState((s) => s.panes);
  const surfacePanes = useClientState((s) => s.surfacePanes);
  const byWorkspace = useClientState((s) => s.panesByWorkspace);
  const unique = new Map<string, Pane>();
  for (const pane of [...panes, ...surfacePanes, ...Object.values(byWorkspace).flat()]) {
    unique.set(pane.id, pane);
  }
  return [...unique.values()]
    .filter((candidate) => candidate.openedBy === paneId)
    .sort((a, b) => b.sort - a.sort);
}

interface OpenerProps {
  opener: Pane;
}

// @unit client.opened-by-button Show the opening pane as an icon button that brings it forward
// The arrow says "back to": the pane points at the one that opened it. The title is the
// tooltip and the accessible name, not visible text.
function OpenerButton({ opener }: OpenerProps) {
  const runtime = useClient();
  const status = usePaneStatus(opener);
  // @call ui.use-pane-title Name the opening pane by its live title
  const title = usePaneTitle(opener);
  return (
    <Button
      variant="ghost"
      size="icon"
      data-pane-ade-slot="opened-by-chip"
      data-state={status?.state}
      title={`Back to ${title}`}
      aria-label={`Back to ${title}`}
      // The header is a drag handle; a press on the button is a click, not a drag.
      onPointerDown={(event) => event.stopPropagation()}
      // @call ui.focus-pane Bring the opening pane forward
      onClick={() => workbench.focusPane(opener.id)}
    >
      {/* The same cue in every theme: this pane points back to the one that opened it. */}
      <Icon name="corner-up-left" />
      <Icon name={runtime.panes[opener.type]?.icon ?? UNKNOWN_PANE_ICON} />
    </Button>
  );
}

interface ChildProps {
  child: Pane;
}

// @unit client.children-chips Show one pane this one opened, by icon, as a button that brings it forward
function ChildButton({ child }: ChildProps) {
  const runtime = useClient();
  const status = usePaneStatus(child);
  // @call ui.use-pane-title Name the opened pane by its live title
  const title = usePaneTitle(child);
  return (
    <Button
      variant="ghost"
      size="icon"
      data-pane-ade-slot="pane-child-chip"
      data-state={status?.state}
      title={`Opened: ${title}`}
      aria-label={`Opened: ${title}`}
      onPointerDown={(event) => event.stopPropagation()}
      // @call ui.focus-pane Bring the opened pane forward
      onClick={() => workbench.focusPane(child.id)}
    >
      {/* The mirror of the back arrow: this pane was opened from the one showing it. */}
      <Icon name="corner-down-right" />
      <Icon name={runtime.panes[child.type]?.icon ?? UNKNOWN_PANE_ICON} />
    </Button>
  );
}
