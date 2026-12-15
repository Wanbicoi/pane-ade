import { CONTRACT_VERSION, type PaneManifest } from "@pane-ade/sdk";
import { explorerPaneDefinition } from "./pane.ts";

export const explorerManifest = {
  id: "explorer",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: { explorer: explorerPaneDefinition },
  commands: [
    {
      id: "pane.newExplorer",
      title: "New explorer pane",
      group: "pane",
      keywords: ["files", "folders", "browse", "tree", "explorer"],
      bar: { side: "right", menu: "new-pane", order: 19, label: "explorer", icon: "files" },
    },
    {
      id: "explorer.open",
      title: "Open explorer",
      group: "explorer",
      keywords: ["files", "folders", "browse", "tree", "explorer"],
    },
    {
      id: "explorer.review",
      title: "Review changes since a git revision",
      group: "explorer",
      keywords: ["diff", "changes", "commit", "range", "files", "agent", "review", "git"],
    },
  ],
} as const satisfies PaneManifest;
