import { useClientState } from "@pane-ade/ui";
import type { ReactElement } from "react";
import { AgentsPaneView } from "./AgentsPaneView.tsx";
import { NO_CHOICES, useAgents, useAgentsChoices, useAgentsScope } from "./state.ts";
import { useAgentsView } from "./use-agents-view.ts";

interface AgentsPaneProps {
  paneId: string;
}

// @unit agent.pane List agents with live status (headless)
export function AgentsPane({ paneId }: AgentsPaneProps): ReactElement {
  const hasAgents = useAgents((s) => s.agents.length > 0);
  const error = useAgents((s) => s.error);
  const focusedPaneId = useClientState((s) => s.focusedPaneId);
  // The group switch is this pane's; the workspace switch is shared with the bar's dots.
  const { grouped } = useAgentsChoices((s) => s.choices.get(paneId) ?? NO_CHOICES);
  const thisWorkspaceOnly = useAgentsScope((s) => s.thisWorkspaceOnly);
  // @call agent.use-view Derive the rows, the workspace sections and the lead rows the pane shows
  const view = useAgentsView();

  return (
    <AgentsPaneView
      view={view}
      grouped={grouped}
      thisWorkspaceOnly={thisWorkspaceOnly}
      hasAgents={hasAgents}
      error={error}
      focusedPaneId={focusedPaneId}
    />
  );
}
