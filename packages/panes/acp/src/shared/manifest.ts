import { CONTRACT_VERSION, type PaneManifest } from "@pane-ade/sdk";
import { acpPaneDefinition, acpSubagentPaneDefinition } from "./pane.ts";

export const acpManifest = {
  id: "acp",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: { acp: acpPaneDefinition, subagent: acpSubagentPaneDefinition },
  commands: [
    {
      id: "pane.newAcp",
      title: "New agent chat pane",
      group: "pane",
      keywords: ["agent", "chat", "claude", "acp", "ai", "opencode", "assistant"],
      bar: {
        side: "right",
        menu: "new-pane",
        order: 11,
        label: "agent chat",
        icon: "message-square",
      },
    },
    {
      id: "acp.history",
      title: "Open an earlier agent session",
      group: "pane",
      keywords: ["agent", "chat", "history", "session", "resume", "previous", "acp"],
    },
    {
      id: "acp.quoteSelection",
      title: "Quote the selection into an agent chat",
      group: "pane",
      keywords: ["agent", "chat", "quote", "comment", "review", "selection", "acp"],
      selection: {
        order: 10,
        label: "Ask agent",
        icon: "message-square",
        note: {
          placeholder: "Comment for the agent (optional)",
          actions: [
            { id: "add", label: "Add to chat" },
            { id: "send", label: "Send" },
          ],
        },
      },
    },
  ],
} as const satisfies PaneManifest;
