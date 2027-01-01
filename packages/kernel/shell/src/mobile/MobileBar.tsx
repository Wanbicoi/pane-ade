import type { ReactElement } from "react";
import { BarView } from "../bar/BarView.tsx";
import type { BarRegion } from "../bar/defaultBar.ts";
import { useMobileBar } from "./useMobileBar.ts";

interface Props {
  /** The workspace whose view the buttons act on; each command entry receives it as `workspaceId`. */
  workspaceId: string | null;
}

const MOBILE_REGIONS: readonly BarRegion[] = ["mobile"];

// @unit client.mobile-bar Render the row below the pane: the mobile region of the shared bar
// One row replaces the desktop bar's three regions.
export function MobileBar({ workspaceId }: Props): ReactElement {
  // @call client.use-mobile-bar Resolve the mobile entries
  const bar = useMobileBar(workspaceId);
  return (
    <nav data-pane-ade-slot="mobile-bar" aria-label="Mobile navigation">
      {/* @call client.bar-view Render the one region */}
      <BarView bar={bar} regions={MOBILE_REGIONS} />
    </nav>
  );
}
