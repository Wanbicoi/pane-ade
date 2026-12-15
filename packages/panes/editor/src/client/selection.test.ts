import { describe, expect, test } from "bun:test";
import { EditorSelection, EditorState } from "@codemirror/state";
import { editorSelection } from "./selection.ts";

function stateWith(doc: string, from: number, to: number): EditorState {
  return EditorState.create({ doc, selection: EditorSelection.single(from, to) });
}

const DOC = "one\ntwo\nthree\nfour";

describe("editor selection", () => {
  test("cites the file and the lines the selection covers", () => {
    const selection = editorSelection(stateWith(DOC, 4, 13), "/w/a.ts");
    expect(selection).toEqual({
      text: "two\nthree",
      cite: "/w/a.ts:2-3",
      file: { path: "/w/a.ts", startLine: 2, endLine: 3 },
    });
  });

  test("a selection ending at the start of a line does not count that line", () => {
    expect(editorSelection(stateWith(DOC, 4, 8), "/w/a.ts")?.file).toEqual({
      path: "/w/a.ts",
      startLine: 2,
      endLine: 2,
    });
  });

  test("an empty selection reads as nothing", () => {
    expect(editorSelection(stateWith(DOC, 2, 2), "/w/a.ts")).toBeUndefined();
  });

  test("a blank selection reads as nothing", () => {
    expect(editorSelection(stateWith("a   b", 1, 4), "/w/a.ts")).toBeUndefined();
  });

  test("an editor with no file cites its lines only", () => {
    expect(editorSelection(stateWith(DOC, 0, 3), null)).toEqual({
      text: "one",
      cite: "unsaved editor, lines 1-1",
    });
  });
});
