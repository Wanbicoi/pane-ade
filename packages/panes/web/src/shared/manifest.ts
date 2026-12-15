import { CONTRACT_VERSION, type PaneManifest } from "@pane-ade/sdk";
import { webPaneDefinition } from "./pane.ts";

const webPane = {
  ...webPaneDefinition,
} as const;

export const webManifest = {
  id: "web",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: { web: webPane },
  commands: [
    {
      id: "pane.newWeb",
      title: "New web pane",
      group: "pane",
      keywords: ["browser", "url", "link", "http"],
      bar: { side: "right", menu: "new-pane", order: 15, label: "web", icon: "globe" },
    },
    {
      id: "web.openLink",
      title: "Open URL in web pane",
      group: "pane",
      keywords: ["browser", "url", "link", "http"],
    },
    {
      id: "web.openFile",
      title: "Open local HTML file in web pane",
      group: "pane",
      keywords: ["browser", "html", "file", "path", "preview"],
    },
    {
      id: "web.openExternal",
      title: "Open URL in browser tab",
      group: "pane",
      keywords: ["browser", "url", "link", "http", "tab"],
    },
  ],
} as const satisfies PaneManifest;
