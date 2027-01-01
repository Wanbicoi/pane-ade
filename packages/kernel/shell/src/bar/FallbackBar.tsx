import { DEFAULT_BAR } from "@pane-ade/core";
import { useClient } from "@pane-ade/ui";
import type { ReactElement } from "react";
import { BarView } from "./BarView.tsx";
import { composeDefaultBar, DESKTOP_REGIONS } from "./defaultBar.ts";

const RESET = { command: "layout.reset", icon: "rotate-ccw" } as const;

// @unit client.fallback-bar Render the default bar when no dock side shows one (headless)
// Keeps the default entries and the dock reset reachable when the bar was left
// out of the dock config, so a bad layout can always be undone from the screen.
export function FallbackBar(): ReactElement {
  const runtime = useClient();
  // @call client.bar-default-entries Compose the default entries
  const bar = composeDefaultBar(DEFAULT_BAR, runtime.commandMeta, runtime.barWidgets);
  return (
    <header data-pane-ade-slot="fallback-bar">
      {/* @call client.bar-view Render the regions, with the dock reset last */}
      <BarView bar={{ ...bar, right: [...bar.right, RESET] }} regions={DESKTOP_REGIONS} />
    </header>
  );
}
