import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

const SELECTION = "var(--pane-ade-color-selection, color-mix(in srgb, #4c8dff 35%, transparent))";

export function editorBaseTheme(): Extension {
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
    ".cm-lineNumbers .cm-gutterElement": { minWidth: "3ch", padding: "0 8px 0 12px" },
    "&.cm-focused": { outline: "none" },
    // The drawn selection: a tint of the theme's accent, so text stays readable on it.
    ".cm-selectionBackground": { backgroundColor: SELECTION },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": {
      backgroundColor: SELECTION,
    },
    // Find panel: layout only. Its buttons and inputs carry the shared `button` and `input`
    // slots, so the theme draws them like the rest of the app.
    ".cm-panels": {
      backgroundColor: "inherit",
      color: "inherit",
      fontFamily: "var(--pane-ade-mono-font, ui-monospace, SFMono-Regular, Menlo, monospace)",
    },
    ".cm-panels-top": {
      borderBottom: "1px dashed color-mix(in srgb, currentColor 40%, transparent)",
    },
    ".pane-ade-find": {
      position: "relative",
      display: "flex",
      flexDirection: "column",
      gap: "4px",
      padding: "6px 5ch 6px 1ch",
      fontSize: "inherit",
    },
    ".pane-ade-find > div": {
      display: "flex",
      flexWrap: "wrap",
      alignItems: "center",
      gap: "4px 1ch",
    },
    ".pane-ade-find input": { width: "22ch", minWidth: "0" },
    ".pane-ade-find > [data-size=icon]": { position: "absolute", top: "6px", right: "1ch" },
    ".cm-searchMatch": {
      backgroundColor: "color-mix(in srgb, #e5b800 35%, transparent)",
      outline: "none",
      borderBottom: "1px solid #e5b800",
    },
    ".cm-searchMatch.cm-searchMatch-selected": {
      backgroundColor: "color-mix(in srgb, #ff8a00 50%, transparent)",
    },
  });
}
