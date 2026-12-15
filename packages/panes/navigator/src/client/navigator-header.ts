import type { PaneHeader } from "@pane-ade/sdk/client";
import type { Pane } from "@pane-ade/ui";
import { reportNavigatorError, useNavigator } from "./state.ts";
import { backTarget, forwardTarget } from "./trail.ts";

// @unit navigator.pane-navigator-header The navigator's Back and Forward buttons in its pane header
export function useNavigatorHeader(pane: Pane): PaneHeader | undefined {
  const trail = useNavigator((state) => state.trail);
  if (pane.type !== "navigator") return undefined;
  return {
    actions: [
      {
        id: "back",
        label: "Go back",
        icon: "arrow-left",
        disabled: backTarget(trail) === null,
        // @call navigator.back Go back in the history
        onSelect: () => void useNavigator.getState().back().catch(reportNavigatorError),
      },
      {
        id: "forward",
        label: "Go forward",
        icon: "arrow-right",
        disabled: forwardTarget(trail) === null,
        // @call navigator.forward Go forward in the history
        onSelect: () => void useNavigator.getState().forward().catch(reportNavigatorError),
      },
    ],
  };
}
