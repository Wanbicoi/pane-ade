import type { ReactElement } from "react";
import { AgentDotsView } from "./AgentDotsView.tsx";
import { useAgentDots } from "./use-agent-dots.ts";

// @unit agent.bar-dots See each agent pane as a dot with its short title on the bar, coloured by its state
export function AgentDots(): ReactElement | null {
  // @call agent.use-dots Read the dots
  const state = useAgentDots();
  // @call agent.dots-view Draw the dots
  return <AgentDotsView {...state} />;
}
