import { Annotation, type Transaction } from "@codemirror/state";

/**
 * Marks the transaction that loads a file's text into the editor. Loading
 * replaces the document, but it is not an edit the user made.
 */
export const LOAD_ANNOTATION = Annotation.define<boolean>();

interface DocumentUpdate {
  readonly docChanged: boolean;
  readonly transactions: readonly Transaction[];
}

// @unit editor.marks-dirty Decide whether an update is an unsaved edit
// A programmatic load changes the document without raising the dirty
// flag; only edits that do not carry the load annotation count.
export function marksDirty(update: DocumentUpdate): boolean {
  return update.docChanged && !update.transactions.some((tr) => tr.annotation(LOAD_ANNOTATION));
}
