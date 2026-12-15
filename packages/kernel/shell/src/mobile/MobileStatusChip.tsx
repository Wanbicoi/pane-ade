import { type Pane, usePaneStatus, usePaneTitle } from "@pane-ade/ui";
import { showMobilePane } from "@pane-ade/ui/host";
import type { ReactElement } from "react";
import { MobileChip } from "./MobileChip.tsx";

interface Props {
  pane: Pane;
  shownPaneId: string | null;
}

// @unit client.mobile-status-chip Show a chip for a pane that reports a status, from any workspace
// Nothing renders for a pane without one, so the strip lists only what is
// worth a glance: a pane whose work is running, blocked or done.
export function MobileStatusChip({ pane, shownPaneId }: Props): ReactElement | null {
  // @call ui.use-pane-status Read the status the panes report for this pane
  const status = usePaneStatus(pane);
  // @call ui.use-pane-title Name the pane by its live title
  const title = usePaneTitle(pane);
  if (!status) return null;
  return (
    // @call client.mobile-chip Render the chip
    <MobileChip
      title={status.title ?? title}
      state={status.state}
      badge={status.badge}
      priority={status.priority}
      label={status.label}
      detail={status.detail}
      active={shownPaneId === pane.id}
      // @call ui.show-mobile-pane Show the pane in this view
      onShow={() => showMobilePane(pane.id)}
    />
  );
}
