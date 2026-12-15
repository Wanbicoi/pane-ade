import type { EditorState } from "@codemirror/state";
import type { PaneSelection } from "@pane-ade/sdk";

// @unit editor.read-selection Cite the editor's selected text by its file and lines
// The main selection range only; an empty range or a file with no path reads as
// nothing, and a selection ending at the start of a line does not count that line.
export function editorSelection(
  state: EditorState,
  path: string | null,
): PaneSelection | undefined {
  const { from, to } = state.selection.main;
  if (from === to) return undefined;
  const text = state.sliceDoc(from, to);
  if (text.trim() === "") return undefined;
  const startLine = state.doc.lineAt(from).number;
  const end = state.doc.lineAt(to);
  const endLine = to === end.from && end.number > startLine ? end.number - 1 : end.number;
  if (path === null) return { text, cite: `unsaved editor, lines ${startLine}-${endLine}` };
  const lines = startLine === endLine ? `${startLine}` : `${startLine}-${endLine}`;
  return { text, cite: `${path}:${lines}`, file: { path, startLine, endLine } };
}
