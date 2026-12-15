import type { ReactElement } from "react";
import { StateIcon } from "./StateIcon.tsx";
import type { DisplayState } from "./state.ts";

// @unit agent.pane-agent-badge Render the agent badge in a pane header
// Only the state icon shows: the pane's title already names it. The agent's app is the
// badge's tooltip.
export function PaneAgentBadge({
  state,
  app,
}: {
  state: DisplayState;
  app: string | null;
}): ReactElement {
  return (
    <span data-pane-ade-slot="pane-agent" title={app ? `${app}: ${state}` : state}>
      {/* @call agent.state-icon Show the state icon */}
      <StateIcon state={state} />
    </span>
  );
}
