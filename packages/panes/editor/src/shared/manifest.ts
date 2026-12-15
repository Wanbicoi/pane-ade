import { CONTRACT_VERSION, type PaneManifest } from "@pane-ade/sdk";
import { markdownPaneDefinition } from "./markdown.ts";
import { editorPaneDefinition } from "./pane.ts";

const editorPane = {
  ...editorPaneDefinition,
} as const;

const markdownPane = {
  ...markdownPaneDefinition,
} as const;

export const editorManifest = {
  id: "editor",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: {
    editor: editorPane,
    markdown: markdownPane,
  },
  commands: [
    {
      id: "pane.newEditor",
      title: "New editor pane",
      group: "pane",
      keywords: ["file", "code", "codemirror"],
      bar: { side: "right", menu: "new-pane", order: 11, label: "editor", icon: "file-code" },
    },
    {
      id: "pane.newMarkdown",
      title: "New markdown pane",
      group: "pane",
      keywords: ["preview", "render", "docs", "readme"],
      bar: {
        side: "right",
        menu: "new-pane",
        order: 17,
        label: "markdown",
        icon: "book-open-text",
      },
    },
    {
      id: "editor.openLink",
      title: "Open file path in editor pane",
      group: "pane",
      keywords: ["file", "path", "link", "open"],
    },
    {
      id: "editor.openFile",
      title: "Open file in editor",
      group: "pane",
      keywords: ["edit", "source", "markdown", "html", "image"],
    },
    {
      id: "markdown.open",
      title: "Open markdown preview",
      group: "pane",
      keywords: ["preview", "render", "docs", "readme"],
    },
  ],
} as const satisfies PaneManifest;
