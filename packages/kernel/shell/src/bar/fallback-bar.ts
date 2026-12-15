import type { Pane } from "@pane-ade/ui";
import { type DockSurface, stacksOf } from "@pane-ade/ui/host";

// @unit client.has-visible-bar Whether any dock side currently shows a bar pane
// Only a bar that is the active pane of its stack counts: a bar tucked
// behind another tab shows nothing, so the shell still needs its fallback.
export function hasVisibleBar(sides: readonly DockSurface[], panes: readonly Pane[]): boolean {
  return sides.some((side) =>
    stacksOf(side.root).some((stack) =>
      panes.some((pane) => pane.id === stack.active && pane.type === "bar"),
    ),
  );
}
