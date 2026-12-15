import { parsePaneConfig } from "@pane-ade/sdk";
import type { PaneHeader } from "@pane-ade/sdk/client";
import { type Pane, workbench } from "@pane-ade/ui";
import { markdownPaneDefinition } from "../../shared/index.ts";

// @unit editor.pane-markdown-header The markdown pane's header button that edits the file
export function markdownHeader(pane: Pane): PaneHeader | undefined {
  if (pane.type !== "markdown") return undefined;
  const { path } = parsePaneConfig(markdownPaneDefinition, pane.config);
  if (!path) return undefined;
  return {
    actions: [
      {
        id: "open-in-editor",
        label: "Open in editor",
        icon: "pencil",
        // @call ui.run-command Edit the file in the editor view
        onSelect: () => workbench.runCommand("editor.openFile", { path }),
      },
    ],
  };
}
