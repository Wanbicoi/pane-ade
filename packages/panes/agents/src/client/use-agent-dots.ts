import { useClientState, workbench } from "@pane-ade/ui";
import { type AgentDot, agentDots } from "./agent-dots.ts";
import { useAgentsView } from "./use-agents-view.ts";

interface AgentDotsState {
  dots: AgentDot[];
  focusedPaneId: string | null;
  onFocus(paneId: string): void;
}

// @unit agent.use-dots Read the dots the bar draws and the pane a click focuses
// The dots follow the agents pane's workspace switch, so both list the same agents.
// A click focuses the agent's pane, switching workspace when it is elsewhere.
export function useAgentDots(): AgentDotsState {
  const focusedPaneId = useClientState((s) => s.focusedPaneId);
  // @call agent.use-view Read the rows the agents pane shows
  const view = useAgentsView();
  // @call agent.dots Derive one dot per agent pane
  const dots = agentDots(view);
  const focus = (paneId: string) => {
    // @call ui.focus-pane Focus the agent's pane
    workbench.focusPane(paneId);
  };
  return { dots, focusedPaneId, onFocus: focus };
}
