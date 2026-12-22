import { openSearchPanel, search } from "@codemirror/search";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { CssHooksScenario } from "@pane-ade/sdk/client";
import { MermaidView, seedClientState } from "@pane-ade/ui";
import { type ReactElement, useEffect, useRef } from "react";
import { editorBaseTheme } from "./codemirror.ts";
import { EditorPaneView, type EditorPaneViewProps } from "./EditorPane.tsx";
import { createFindPanel } from "./find-panel.ts";
import { MarkdownPaneView, type MarkdownPaneViewProps } from "./markdown/MarkdownPane.tsx";

const noop = (): void => {};

/** A CodeMirror view with the find panel open, so a theme can see its button and input slots. */
function FindPanelOpen(): ReactElement {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return undefined;
    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: "pane-ade finds text in the open file.\nFind it again: pane-ade.",
        extensions: [editorBaseTheme(), search({ top: true, createPanel: createFindPanel })],
      }),
    });
    openSearchPanel(view);
    return () => view.destroy();
  }, []);
  return <div ref={host} />;
}

/**
 * The text a restore landed in. CodeMirror puts the `editor-restored-line` slot on the line
 * itself and takes it away again when the mark fades; this shows the markup it produces.
 */
function RestoredLine(): ReactElement {
  return (
    <div className="cm-content">
      <div className="cm-line">const first = 1;</div>
      <div className="cm-line" data-pane-ade-slot="editor-restored-line">
        const restored = 2;
      </div>
      <div className="cm-line">const last = 3;</div>
    </div>
  );
}

function editor(patch: Partial<EditorPaneViewProps>): () => React.ReactElement {
  return () => (
    <EditorPaneView
      path={null}
      document={{ kind: "empty" }}
      saveProblem={null}
      changedOnDisk={false}
      onReload={noop}
      onOverwrite={noop}
      pathInput=""
      onPathInput={noop}
      onOpen={noop}
      {...patch}
    />
  );
}

function markdown(patch: Partial<MarkdownPaneViewProps>): () => React.ReactElement {
  return () => (
    <MarkdownPaneView
      paneId="p1"
      workspaceId="w1"
      path="/home/user/pane-ade/README.md"
      pathInput=""
      onPathInput={noop}
      onSubmitPath={noop}
      content={null}
      error={null}
      linkError={null}
      loading={false}
      tooLarge={false}
      empty={false}
      onLoad={noop}
      onRenderAnyway={noop}
      onLinkError={noop}
      {...patch}
    />
  );
}

const DOCUMENT = [
  "# pane-ade",
  "",
  "Some *text* with a [link](https://example.com).",
  "",
  "![diagram](file:///tmp/missing.png)",
  "",
  "```mermaid",
  "graph TD; A-->B;",
  "```",
].join("\n");

export const editorCssHooks: readonly CssHooksScenario[] = [
  {
    kind: "pane",
    name: "editor",
    title: "No file",
    about:
      "An empty pane asks for a path. `editor-host` is hidden (`data-hidden`) until a file is open.",
    render: editor({}),
  },
  {
    kind: "pane",
    name: "editor",
    title: "File open",
    about:
      "`editor-host` is the CodeMirror mount point; CodeMirror adds its own DOM inside it. " +
      "Its title, unsaved mark and buttons live in the pane header, not here.",
    render: editor({
      path: "/home/user/pane-ade/README.md",
      document: { kind: "ready", text: "" },
    }),
  },
  {
    kind: "pane",
    name: "editor",
    title: "Loading a file",
    about: "The read is in flight; `editor-loading` sits above the host.",
    render: editor({ path: "/home/user/pane-ade/README.md", document: { kind: "loading" } }),
  },
  {
    kind: "pane",
    name: "editor",
    title: "Changed on disk",
    about:
      "The file changed on disk while the pane holds unsaved edits. `changed-on-disk` offers " +
      "Reload (take the disk text) and Overwrite (save the pane's text).",
    render: editor({
      path: "/home/user/pane-ade/src/index.ts",
      changedOnDisk: true,
    }),
  },
  {
    kind: "pane",
    name: "editor",
    title: "Find panel open",
    about:
      "Ctrl/Cmd+F opens the find panel above the text. Its buttons carry the `button` slot and " +
      'its fields the `input` slot; a toggle that is on has `aria-pressed` and `data-variant="primary"`. ' +
      "CodeMirror marks matches with `.cm-searchMatch`.",
    render: () => <FindPanelOpen />,
  },
  {
    kind: "pane",
    name: "editor",
    title: "Restored line",
    about:
      "A restore (the navigator going back) or an open at a line (a file link, a search hit) " +
      "put the cursor on a line: that line carries `editor-restored-line` for about a second " +
      "and a half. Style the slot to draw and fade the mark.",
    render: () => <RestoredLine />,
  },
  {
    kind: "pane",
    name: "editor",
    title: "Read or save failed",
    render: editor({
      path: "/home/user/pane-ade/src/index.ts",
      document: { kind: "error", message: "ENOENT: no such file" },
      saveProblem: "file changed on disk",
    }),
  },
  {
    kind: "pane",
    name: "markdown",
    title: "No file",
    render: markdown({ path: null }),
  },
  {
    kind: "pane",
    name: "markdown",
    title: "Loading",
    render: markdown({ loading: true }),
  },
  {
    kind: "pane",
    name: "markdown",
    title: "Rendered document",
    about:
      "Links and images resolve against the file's directory. An image that cannot be resolved " +
      "shows its alt text in `markdown-image-missing`. A mermaid fence renders as a diagram.",
    render: markdown({ content: DOCUMENT }),
  },
  {
    kind: "pane",
    name: "markdown",
    title: "Code block and folding",
    about:
      "A code block's header holds the copy button and the collapse toggle (`markdown-code-bar`). " +
      "A heading's section and a nested list fold from their guide (`guide-line`).",
    render: markdown({
      content: "## Code\n\n```ts\nconst a = 1;\n```\n\n## List\n\n- outer\n  - inner\n",
    }),
  },
  {
    kind: "pane",
    name: "markdown",
    title: "A link in the preview text",
    about:
      "A configured link pattern that lists the markdown pane turns its matches in the " +
      "document's text into `markdown-link` buttons; the configured gesture opens one.",
    seed: () =>
      seedClientState({
        config: {
          keymap: { leader: "ctrl+b", timeoutMs: 1000, bindings: {} },
          sections: {
            links: {
              patterns: [
                { pattern: "[a-z/]+\\.ts", panes: ["markdown"], command: "editor.openLink" },
              ],
            },
          },
        },
      }),
    render: markdown({ content: "The helper is in src/helper.ts." }),
  },
  {
    kind: "pane",
    name: "markdown",
    title: "Table with column resize handles",
    about:
      "Each header cell ends in a `column-resize` separator. Dragging it, or the " +
      "arrow keys on it, sets that column's width; a double click gives the layout back.",
    render: markdown({
      content: "| Key | Meaning |\n| --- | --- |\n| a | the first letter |\n| b | the second |\n",
    }),
  },
  {
    kind: "pane",
    name: "markdown",
    title: "Empty document",
    render: markdown({ content: "  \n", empty: true }),
  },
  {
    kind: "pane",
    name: "markdown",
    title: "Too large to render",
    render: markdown({ content: "x".repeat(1_000_001), tooLarge: true }),
  },
  {
    kind: "pane",
    name: "markdown",
    title: "Read failed",
    render: markdown({ error: "ENOENT: no such file", linkError: "cannot open ./missing.md" }),
  },
  {
    kind: "pane",
    name: "markdown",
    title: "Mermaid diagram",
    about: "The SVG is inserted as the diagram's content.",
    render: () => <MermaidView code="graph TD; A-->B;" svg="<svg></svg>" error={null} />,
  },
  {
    kind: "pane",
    name: "markdown",
    title: "Mermaid diagram failed",
    render: () => <MermaidView code="graph TD; A-->" svg={null} error="Parse error on line 1" />,
  },
];
