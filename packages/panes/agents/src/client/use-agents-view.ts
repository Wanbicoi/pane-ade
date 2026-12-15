import { useAllPanes, useClientState, useShellWorkspaceId } from "@pane-ade/ui";
import { type AgentsView, agentsView, useAgents, useAgentsScope } from "./state.ts";

// @unit agent.use-view Read the agents view the pane and the bar's dots share
// Both follow the one workspace switch, so they always list the same agents.
export function useAgentsView(): AgentsView {
  const agents = useAgents((s) => s.agents);
  const panes = useAllPanes();
  const workspaces = useClientState((s) => s.workspaces);
  const surfacePanes = useClientState((s) => s.surfacePanes);
  const shellWorkspaceId = useShellWorkspaceId();
  const thisWorkspaceOnly = useAgentsScope((s) => s.thisWorkspaceOnly);
  // @call agent.view Derive the rows, the workspace sections and the lead rows
  return agentsView({
    agents,
    panes,
    dockPaneIds: new Set(surfacePanes.map((pane) => pane.id)),
    workspaces,
    firstWorkspaceId: shellWorkspaceId ?? undefined,
    thisWorkspaceOnly,
  });
}
