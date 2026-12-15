import { CONTRACT_VERSION, emptyPaneDefinition, type PaneManifest } from "@pane-ade/sdk";

const agentsPane = emptyPaneDefinition("agents", {
  singleton: true,
  traits: { narrow: true },
});

export const agentsManifest = {
  id: "agents",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: { agents: agentsPane },
  // @unit agent.pane-agents-commands Commands
  commands: [
    {
      // @call agent.cmd-new-agents pane.newAgents — New agents pane
      id: "pane.newAgents",
      title: "New agents pane",
      group: "pane",
      keywords: ["status", "osc", "list"],
      bar: {
        side: "right",
        menu: "new-pane",
        order: 12,
        label: "agents",
        icon: "users",
        separatorBefore: true,
      },
    },
    {
      // @call agent.cmd-focus-agents pane.focusAgents — Focus agents pane
      id: "pane.focusAgents",
      title: "Focus agents pane",
      group: "pane",
      keywords: ["status"],
    },
  ],
} as const satisfies PaneManifest;
