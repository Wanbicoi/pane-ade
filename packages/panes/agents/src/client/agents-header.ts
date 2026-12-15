import type { PaneHeader } from "@pane-ade/sdk/client";
import type { Pane } from "@pane-ade/ui";
import { NO_CHOICES, useAgentsChoices, useAgentsScope } from "./state.ts";

// @unit agent.pane-agents-header The agents pane's title, workspace-only and group switches in its pane header
export function useAgentsHeader(pane: Pane): PaneHeader | undefined {
  const choices = useAgentsChoices((s) => s.choices.get(pane.id) ?? NO_CHOICES);
  const thisWorkspaceOnly = useAgentsScope((s) => s.thisWorkspaceOnly);
  const toggleScope = () => {
    // @call agent.filter-workspace Keep only the agents of the current workspace, here and on the bar
    useAgentsScope.getState().toggle();
  };
  if (pane.type !== "agents") return undefined;
  return {
    title: "agents",
    actions: [
      {
        id: "this-workspace",
        label: "This workspace only",
        icon: thisWorkspaceOnly ? "locate-fixed" : "locate",
        checked: thisWorkspaceOnly,
        onSelect: toggleScope,
      },
      {
        id: "group",
        label: "Group by workspace",
        icon: choices.grouped ? "folder-tree" : "list",
        checked: choices.grouped,
        // @call agent.group-by-workspace Show one section per workspace
        onSelect: () => useAgentsChoices.getState().update(pane.id, { grouped: !choices.grouped }),
      },
    ],
  };
}
