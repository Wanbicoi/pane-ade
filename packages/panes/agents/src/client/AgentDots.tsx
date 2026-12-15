import { useClientState, workbench } from "@pane-ade/ui";
import type { ReactElement } from "react";
import { AgentDotsView } from "./AgentDotsView.tsx";
import { agentDots } from "./agent-dots.ts";
import { useAgentsView } from "./use-agents-view.ts";

// @unit agent.bar-dots See each agent pane as a dot on the bar, coloured by its state
// The dots follow the agents pane's workspace switch, so both list the same agents.
// A click focuses the agent's pane, switching workspace when it is elsewhere.
export function AgentDots(): ReactElement | null {
  const focusedPaneId = useClientState((s) => s.focusedPaneId);
  // @call agent.use-view Read the rows the agents pane shows
  const view = useAgentsView();
  // @call agent.dots Derive one dot per agent pane
  const dots = agentDots(view);
  const focus = (paneId: string) => {
    // @call ui.focus-pane Focus the agent's pane
    workbench.focusPane(paneId);
  };
  // @call agent.dots-view Draw the dots
  return <AgentDotsView dots={dots} focusedPaneId={focusedPaneId} onFocus={focus} />;
}
