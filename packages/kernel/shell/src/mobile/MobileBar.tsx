import type { ReactElement } from "react";
import { BarView } from "../bar/BarView.tsx";
import { useMobileBar } from "./useMobileBar.ts";

interface Props {
  /** The workspace whose view the buttons act on; each command entry receives it as `workspaceId`. */
  workspaceId: string | null;
}

// @unit client.mobile-bar Render the row below the pane: the mobile view's bar, in the desktop bar's three regions
export function MobileBar({ workspaceId }: Props): ReactElement {
  // @call client.use-mobile-bar Resolve the mobile entries
  const bar = useMobileBar(workspaceId);
  return (
    <nav data-pane-ade-slot="mobile-bar" aria-label="Mobile navigation">
      {/* @call client.bar-view Render the left, center and right regions */}
      <BarView bar={bar} />
    </nav>
  );
}
