type DiskChangeAction = "ignore" | "reload" | "conflict";

// @unit editor.decide-disk-change Decide whether a change on disk reloads, conflicts or is ignored
// The same text is ignored, which also covers the editor's own save. A pane
// with unsaved edits keeps them and reports a conflict; a clean pane takes the
// disk text.
export function decideDiskChange(input: {
  disk: string;
  current: string;
  dirty: boolean;
}): DiskChangeAction {
  if (input.disk === input.current) return "ignore";
  return input.dirty ? "conflict" : "reload";
}
