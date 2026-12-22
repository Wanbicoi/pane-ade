import { parsePaneConfig } from "@pane-ade/sdk";
import {
  type ClientContext,
  type ClientManifest,
  linkOpenContext,
  type Opener,
  type OpenSpec,
  type PaneView,
  type ResolvedOpenTarget,
} from "@pane-ade/sdk/client";
import { openPickedFile, type Pane, parseFileLink, reportError, workbench } from "@pane-ade/ui";
import type { EditorPaneConfig } from "../shared/index.ts";
import { editorPaneDefinition, markdownPaneDefinition } from "../shared/index.ts";
import { editorManifest } from "../shared/manifest.ts";
import { dropDraft, isEditorDirty, pruneDrafts } from "./drafts.ts";
import { EditorPane } from "./EditorPane.tsx";
import { editorTitle, useEditorHeader } from "./editor-header.ts";
import { MarkdownPane } from "./markdown/MarkdownPane.tsx";
import { markdownHeader } from "./markdown/markdown-header.ts";
import {
  markdownDefaultOpener,
  markdownOpener,
  openMarkdown,
  previewPath,
} from "./markdown/open-markdown.ts";
import { MARKDOWN_EXTENSIONS } from "./markdown/paths.ts";

function markdownTitle(pane: Pane): string {
  const { path } = parsePaneConfig(markdownPaneDefinition, pane.config);
  return path ? (path.split("/").pop() ?? path) : "markdown";
}

// @unit editor.pane-editor Editor pane #pane
const editorView: PaneView = {
  // @call editor.open-file Open a file from the explorer, search or a link
  // @call editor.submit-path Type a file path into an empty editor
  // @call editor.load-document Load the file or restore its unsaved draft
  // @call editor.show-document Show the text without marking it dirty
  // @call editor.mount-codemirror Edit text with line numbers, folding and indent guides
  // @call editor.apply-wrap Wrap long lines when asked
  // @call editor.toggle-wrap Toggle word wrap from the header
  // @call editor.apply-vim Edit with vim keys unless the pane turns them off
  // @call editor.toggle-vim Toggle vim keys from the header
  // @call editor.ex-command Let :w, :q, :wq and :x act on this pane
  // @call editor.copy-yank Copy a yank to the system clipboard
  // @call editor.apply-yank-on-focus Apply the pane's clipboard choice on focus
  // @call editor.apply-yank-target Follow the pane's clipboard choice while it has focus
  // @call editor.apply-language Highlight syntax by file type
  // @call editor.jump-to-line Jump to a line and column
  // @call editor.on-disk-change Reload or flag a conflict when the file changes on disk
  // @call editor.save-file Save with Ctrl/Cmd+S or the save button
  // @call editor.find-in-file Find and replace in the open file with Ctrl/Cmd+F
  // @call editor.link-click-extension Follow a URL or file link with Ctrl/Cmd+click
  // @call editor.open-markdown Preview a markdown file
  // @call editor.pane-editor-header Show the title, unsaved mark, wrap, preview and save in the header
  // @call editor.save-draft Keep unsaved edits across remounts
  // @call editor.prune-drafts Drop drafts of closed panes
  // @call editor.pane-editor-commands Commands
  icon: "file-code",
  title: editorTitle,
  // NOTE: The config owns the path; a new file gets a fresh pane body (and draft load).
  View: ({ pane }) => (
    <EditorPane
      key={`${pane.id}:${parsePaneConfig(editorPaneDefinition, pane.config).path ?? ""}`}
      pane={pane}
    />
  ),
};

// @unit editor.pane-markdown Markdown pane #pane
const markdownView: PaneView = {
  // @call editor.open-markdown Open or focus a preview of a file
  // @call editor.markdown-submit-path Type a file path into an empty markdown pane
  // @call editor.markdown-load Load and render the file
  // @call ui.use-file-watch Reload the preview when the file changes on disk
  // @call ui.markdown Read GFM with highlighted code, images and mermaid diagrams
  // @call editor.markdown-allow-large Render a large document anyway
  // @call editor.markdown-load Refresh the preview
  // @call editor.open-file Edit the file in the editor
  // @call editor.pane-markdown-commands Commands
  // @call editor.pane-markdown-header Open the file in the editor from the header
  icon: "book-open-text",
  title: markdownTitle,
  View: ({ pane }) => (
    <MarkdownPane
      key={`${pane.id}:${parsePaneConfig(markdownPaneDefinition, pane.config).path ?? ""}`}
      pane={pane}
    />
  ),
};

// @unit editor.open-file Claim a file open for the editor pane
// The editor says which pane already shows the path and refuses to replace one
// with unsaved edits; the kernel owns placement, focus and failure reporting.
// A viewer claims the files it shows, so the editor takes the rest.
function editorSpec(target: ResolvedOpenTarget): OpenSpec {
  if (target.kind !== "file") throw new Error("the editor opens files");
  const config = {
    path: target.path,
    ...(target.line !== undefined ? { line: target.line } : {}),
    ...(target.col !== undefined ? { col: target.col } : {}),
  } satisfies EditorPaneConfig;
  return {
    type: "editor",
    config,
    isSame: (pane) => parsePaneConfig(editorPaneDefinition, pane.config).path === target.path,
    // @call editor.is-editor-dirty Replace a pane only when it has no unsaved edits
    canReplace: (pane) => !isEditorDirty(pane.id),
  };
}

const editorOpener: Opener = {
  kinds: ["file"],
  open: editorSpec,
};

// @unit editor.open-file-in-editor Claim a file open that asks for the editor view
// The way to edit a file a viewer would otherwise open: markdown, HTML, images.
const editorViewOpener: Opener = {
  kinds: ["file"],
  view: "editor",
  // @call editor.open-file Ask for the editor pane
  open: editorSpec,
};

// @unit editor.cmd-new-editor pane.newEditor — New editor pane
const newEditorCommand = () =>
  // @call ui.pick-file Pick a file for the new editor
  void openPickedFile("editor");

// @unit editor.cmd-new-markdown pane.newMarkdown — New markdown pane
const newMarkdownCommand = () =>
  // @call ui.pick-file Pick a markdown file
  void openPickedFile("markdown", MARKDOWN_EXTENSIONS);

// @unit editor.cmd-open-link editor.openLink — Open a file path in an editor pane
// A link pattern runs this with the path as `text`. A relative path resolves
// from `sourcePath`, else from the workspace; a failure is reported as a
// warning. With no `text` it picks a file, like `pane.newEditor`.
const openLinkCommand = (args?: Record<string, unknown>) => {
  const text = typeof args?.text === "string" ? args.text : null;
  if (text === null) {
    // @call ui.pick-file Pick a file instead
    void openPickedFile("editor");
    return;
  }
  // @call ui.parse-file-link Split the text into a path and position
  const link = parseFileLink(text);
  if (!link) {
    reportError(new Error("not a local file link"), {
      severity: "warning",
      source: "editor.openLink",
    });
    return;
  }
  const { path, line, col } = link;
  // @call ui.open Open the linked file as a tab, split or replacement
  void workbench.open({
    target: {
      kind: "file",
      path,
      ...(line !== undefined ? { line } : {}),
      ...(col !== undefined ? { col } : {}),
    },
    ...linkOpenContext(args),
  });
};

// @unit editor.cmd-markdown-open markdown.open — Open markdown preview
const markdownOpenCommand = (args?: Record<string, unknown>) =>
  // @call editor.markdown-preview-path Use the given path or the focused pane
  // @call editor.open-markdown Open or focus the preview
  openMarkdown(previewPath(args), "reuse");

// @unit editor.cmd-open-file editor.openFile — Open a file in the editor pane
// Edit a file a viewer opens by default: the path comes from the arguments or
// from the focused pane (a markdown preview, an image), else a file is picked.
const openFileCommand = (args?: Record<string, unknown>) => {
  // @call editor.markdown-preview-path Use the given path or the focused pane
  const path = previewPath(args);
  if (path === null) {
    // @call ui.pick-file Pick a file instead
    void openPickedFile("editor");
    return;
  }
  // @call ui.open Open the file in the editor beside the viewer
  void workbench.open({
    target: { kind: "file", path },
    view: { id: "editor" },
    placement: "split",
  });
};

// @unit editor.pane-editor-commands Commands
const editorCommands = {
  // @call editor.cmd-new-editor New editor pane
  "pane.newEditor": newEditorCommand,
  // @call editor.cmd-open-link Open a file path in an editor pane
  "editor.openLink": openLinkCommand,
  // @call editor.cmd-open-file Open a file in the editor pane
  "editor.openFile": openFileCommand,
};

// @unit editor.pane-markdown-commands Commands
const markdownCommands = {
  // @call editor.cmd-new-markdown New markdown pane
  // @call editor.cmd-markdown-open Open markdown preview
  "pane.newMarkdown": newMarkdownCommand,
  "markdown.open": markdownOpenCommand,
};

// @unit editor.client Contribute the editor pane UI
// Owns CodeMirror, drafts, the file opener, the read-only Markdown
// preview pane.
function defineEditorManifest(): ClientManifest {
  return {
    ...editorManifest,
    views: { editor: editorView, markdown: markdownView },
    paneHeader: { editor: useEditorHeader, markdown: markdownHeader },
    commandHandlers: { ...editorCommands, ...markdownCommands },
    activate(ctx: ClientContext) {
      ctx.registerOpener(editorOpener);
      ctx.registerOpener(editorViewOpener);
      ctx.registerOpener(markdownOpener);
      ctx.registerOpener(markdownDefaultOpener);
      ctx.onPanesChanged((panes) => pruneDrafts(panes));
      ctx.onPaneRemoved((paneId) => dropDraft(paneId));
    },
  };
}

export const editorClientManifest = defineEditorManifest();
