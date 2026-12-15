import { CONTRACT_VERSION, emptyPaneDefinition, type PaneManifest } from "@pane-ade/sdk";

/** One row of a directory listing, as the server sends it. */
export interface TreeEntry {
  name: string;
  /** Absolute path, ready to hand to the editor. */
  path: string;
  kind: "dir" | "file";
}

// This pane fills the built-in `explorer` slot, so it keeps the built-in's
// pane type and command ids: layouts that already hold explorer panes, the pane
// menu, and the default keymap all keep working.
export const manifest = {
  id: "file-tree",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: {
    explorer: emptyPaneDefinition("explorer", { singleton: true }),
  },
  commands: [
    {
      id: "pane.newExplorer",
      title: "New explorer pane",
      group: "pane",
      keywords: ["files", "folders", "browse", "tree", "explorer"],
    },
    {
      id: "explorer.open",
      title: "Open explorer",
      group: "explorer",
      keywords: ["files", "folders", "browse", "tree", "explorer"],
    },
  ],
} as const satisfies PaneManifest;
