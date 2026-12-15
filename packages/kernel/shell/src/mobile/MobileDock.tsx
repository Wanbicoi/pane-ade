import type { Pane } from "@pane-ade/ui";
import type { ReactElement, ReactNode } from "react";
import { MobileStatusChip } from "./MobileStatusChip.tsx";
import type { PaneGroup } from "./usePaneGroups.ts";

interface Props {
  /** The pane on screen, if any. */
  pane: Pane | undefined;
  groups: readonly PaneGroup[];
  /** The bar, which the dock keeps directly under the chips. */
  children: ReactNode;
}

// @unit client.mobile-dock Render the strip under the pane: the status chips above the bar, both in a thumb's reach
export function MobileDock({ pane, groups, children }: Props): ReactElement {
  return (
    <div data-pane-ade-slot="mobile-dock">
      <div data-pane-ade-slot="mobile-chips">
        {groups.flatMap((group) =>
          group.panes.map((candidate) => (
            // @call client.mobile-status-chip A chip per pane with a status
            <MobileStatusChip key={candidate.id} pane={candidate} shownPaneId={pane?.id ?? null} />
          )),
        )}
      </div>
      {children}
    </div>
  );
}
