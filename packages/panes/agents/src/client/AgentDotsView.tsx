import type { ReactElement } from "react";
import type { AgentDot } from "./agent-dots.ts";
import { StateIcon } from "./StateIcon.tsx";

interface Props {
  dots: readonly AgentDot[];
  focusedPaneId: string | null;
  onFocus(paneId: string): void;
}

// @unit agent.dots-view Draw the agent state icons, each a button titled with its agent
// Nothing is drawn without agents, so the bar keeps no empty gap.
export function AgentDotsView({ dots, focusedPaneId, onFocus }: Props): ReactElement | null {
  if (dots.length === 0) return null;
  return (
    <span data-pane-ade-slot="agent-dots">
      {dots.map((dot) => (
        <button
          key={dot.paneId}
          type="button"
          data-pane-ade-slot="agent-dot"
          data-state={dot.state}
          aria-current={dot.paneId === focusedPaneId || undefined}
          title={dot.title}
          aria-label={dot.title}
          onClick={() => onFocus(dot.paneId)}
        >
          {/* @call agent.state-icon Show the state icon */}
          <StateIcon state={dot.state} />
        </button>
      ))}
    </span>
  );
}
