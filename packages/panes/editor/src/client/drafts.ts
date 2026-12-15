import { useSyncExternalStore } from "react";

interface EditorDraft {
  path: string | null;
  content: string;
  dirty: boolean;
}

const drafts = new Map<string, EditorDraft>();
const dirtyPanes = new Set<string>();
const dirtyListeners = new Set<() => void>();

// @unit editor.mark-pane-dirty Tell the pane header a pane has unsaved edits
export function markPaneDirty(paneId: string): void {
  writeDirty(paneId, "dirty");
}

// @unit editor.mark-pane-clean Tell the pane header a pane has no unsaved edits
export function markPaneClean(paneId: string): void {
  writeDirty(paneId, "clean");
}

function writeDirty(paneId: string, next: "dirty" | "clean"): void {
  const dirty = next === "dirty";
  if (dirty === dirtyPanes.has(paneId)) return;
  if (dirty) dirtyPanes.add(paneId);
  else dirtyPanes.delete(paneId);
  for (const listener of dirtyListeners) listener();
}

function subscribeDirty(listener: () => void): () => void {
  dirtyListeners.add(listener);
  return () => {
    dirtyListeners.delete(listener);
  };
}

// @unit editor.use-pane-dirty Read whether a pane has unsaved edits, so its header can mark them
export function useIsPaneDirty(paneId: string): boolean {
  return useSyncExternalStore(
    subscribeDirty,
    () => dirtyPanes.has(paneId),
    () => false,
  );
}

// @unit editor.save-draft Save an editor draft
export function saveDraft(paneId: string, draft: EditorDraft): void {
  if (!draft.dirty) {
    drafts.delete(paneId);
    return;
  }
  drafts.set(paneId, draft);
}

// @unit editor.load-draft Load an editor draft
export function loadDraft(paneId: string, path: string | null): EditorDraft | null {
  const draft = drafts.get(paneId);
  if (!draft) return null;
  return draft.path === path ? draft : null;
}

// @unit editor.drop-draft Drop an editor draft
export function dropDraft(paneId: string): void {
  drafts.delete(paneId);
}

// @unit editor.is-editor-dirty Check for unsaved edits
export function isEditorDirty(paneId: string): boolean {
  return drafts.get(paneId)?.dirty === true;
}

// @unit editor.prune-drafts Drop drafts for panes that no longer exist
export function pruneDrafts(panes: readonly { id: string }[]): void {
  const live = new Set(panes.map((pane) => pane.id));
  for (const paneId of drafts.keys()) {
    if (!live.has(paneId)) drafts.delete(paneId);
  }
}
