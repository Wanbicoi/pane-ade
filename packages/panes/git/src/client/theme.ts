import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

/* The theme of the git pane's small read-only code view. The grammar lookup is
 * `loadLanguage` from `@pane-ade/ui`. */
const SELECTION = "var(--pane-ade-color-selection, color-mix(in srgb, #4c8dff 35%, transparent))";

export function diffTheme(): Extension {
  return EditorView.theme({
    "&": {
      height: "100%",
      backgroundColor: "transparent",
      fontSize: "var(--pane-ade-editor-font-size, 12.5px)",
    },
    ".cm-scroller": {
      fontFamily: "var(--pane-ade-mono-font, ui-monospace, SFMono-Regular, Menlo, monospace)",
      lineHeight: "1.55",
    },
    ".cm-content": { padding: "8px 0" },
    ".cm-gutters": {
      backgroundColor: "transparent",
      border: "none",
      color: "var(--pane-ade-editor-gutter, #8b94a5)",
    },
    "&.cm-focused": { outline: "none" },
    // The row that stands for the lines the merge view folded away. The merge view paints it
    // with a fixed light or dark grey behind its `&light` and `&dark` scopes and marks it with
    // a glyph many fonts lack; repeating the editor class makes this rule outrank both without
    // an `!important`, and plain dots mark the fold in the theme's own font.
    "&.cm-editor.cm-editor .cm-collapsedLines": {
      color: "var(--pane-ade-editor-gutter, #8b94a5)",
      background: "color-mix(in srgb, currentColor 12%, transparent)",
      padding: "0 1ch",
    },
    "&.cm-editor.cm-editor .cm-collapsedLines:before, &.cm-editor.cm-editor .cm-collapsedLines:after":
      { content: '"···"' },
    ".cm-selectionBackground": { backgroundColor: SELECTION },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": {
      backgroundColor: SELECTION,
    },
  });
}
