import { describe, expect, test } from "bun:test";
import { EditorState, type Transaction } from "@codemirror/state";
import { LOAD_ANNOTATION, marksDirty } from "./document-load.ts";

function updateOf(transaction: Transaction): {
  docChanged: boolean;
  transactions: readonly Transaction[];
} {
  return { docChanged: transaction.docChanged, transactions: [transaction] };
}

describe("editor dirty flag", () => {
  test("opening a non-empty file leaves the editor clean", () => {
    const state = EditorState.create({ doc: "" });
    const load = state.update({
      changes: { from: 0, insert: "export const answer = 42;\n" },
      annotations: LOAD_ANNOTATION.of(true),
    });
    expect(load.docChanged).toBe(true);
    expect(marksDirty(updateOf(load))).toBe(false);
  });

  test("an edit after the load marks the editor dirty", () => {
    const state = EditorState.create({ doc: "export const answer = 42;\n" });
    const edit = state.update({ changes: { from: 0, insert: "// " } });
    expect(marksDirty(updateOf(edit))).toBe(true);
  });
});
