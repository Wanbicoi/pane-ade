import { CONTRACT_VERSION, emptyPaneDefinition, type PaneManifest } from "@pane-ade/sdk";

/*
 * The navigator keeps a tree of the places the user has been (a file and a line, a
 * folder and a row) and walks it. Back and Forward are commands with a bar
 * placement, so the bar shows them without naming this pane.
 */
export const navigatorManifest = {
  id: "navigator",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: { navigator: emptyPaneDefinition("navigator", { singleton: true }) },
  commands: [
    {
      id: "pane.newNavigator",
      title: "New navigator pane",
      group: "pane",
      keywords: ["history", "back", "forward", "tree", "branch"],
      bar: { side: "right", menu: "new-pane", order: 30, label: "navigator", icon: "git-branch" },
    },
    {
      id: "navigator.back",
      title: "Go back",
      group: "navigator",
      keywords: ["history", "previous", "undo"],
      bar: { side: "right", order: 102, icon: "arrow-left" },
    },
    {
      id: "navigator.forward",
      title: "Go forward",
      group: "navigator",
      keywords: ["history", "next", "redo"],
      bar: { side: "right", order: 103, icon: "arrow-right" },
    },
  ],
} as const satisfies PaneManifest;
