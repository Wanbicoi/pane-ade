import { parsePaneConfig } from "@pane-ade/sdk";
import type { PaneHeader, PaneHeaderAction } from "@pane-ade/sdk/client";
import { type Pane, runPaneHandler, trpcSend } from "@pane-ade/ui";
import { type EditorPaneConfig, editorPaneDefinition } from "../shared/index.ts";
import { useIsPaneDirty } from "./drafts.ts";
import { openMarkdown } from "./markdown/open-markdown.ts";
import { isMarkdownPath } from "./markdown/paths.ts";

function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

export function editorTitle(pane: Pane): string {
  const { path } = parsePaneConfig(editorPaneDefinition, pane.config);
  return path ? fileName(path) : "editor";
}

// @unit editor.toggle-wrap Switch word wrap on or off for this pane
function toggleWrap(pane: Pane, config: EditorPaneConfig): void {
  // @call server.app-update-pane Store the choice in the pane config
  trpcSend("pane.update", {
    paneId: pane.id,
    config: { ...config, wrap: config.wrap !== true } satisfies EditorPaneConfig,
  });
}

// @unit editor.toggle-vim Switch vim keys on or off for this pane
function toggleVim(pane: Pane, config: EditorPaneConfig): void {
  // @call server.app-update-pane Store the choice in the pane config
  trpcSend("pane.update", {
    paneId: pane.id,
    config: { ...config, vim: config.vim === false } satisfies EditorPaneConfig,
  });
}

// @unit editor.pane-editor-header The editor's title, unsaved mark and buttons in its pane header
// The title gets a dot while the pane has unsaved edits. Save is disabled until it does.
export function useEditorHeader(pane: Pane): PaneHeader | undefined {
  const dirty = useIsPaneDirty(pane.id);
  if (pane.type !== "editor") return undefined;
  const config = parsePaneConfig(editorPaneDefinition, pane.config);
  const path = config.path;
  const actions: PaneHeaderAction[] = [];
  if (path && isMarkdownPath(path)) {
    actions.push({
      id: "preview-markdown",
      label: "Preview markdown",
      icon: "eye",
      // @call editor.open-markdown Preview a markdown file
      onSelect: () => openMarkdown(path),
    });
  }
  actions.push({
    id: "word-wrap",
    label: "Word wrap",
    icon: config.wrap === true ? "wrap-text" : "arrow-right-to-line",
    checked: config.wrap === true,
    onSelect: () => toggleWrap(pane, config),
  });
  actions.push({
    id: "vim-keys",
    label: "Vim keys",
    icon: "keyboard",
    checked: config.vim !== false,
    onSelect: () => toggleVim(pane, config),
  });
  if (path) {
    actions.push({
      id: "save",
      label: "Save file",
      icon: "save",
      disabled: !dirty,
      // @call editor.save-file Save the file from the header
      onSelect: () => runPaneHandler(pane.id, "save"),
    });
  }
  return {
    title: path && dirty ? `${fileName(path)} •` : undefined,
    actions,
  };
}
