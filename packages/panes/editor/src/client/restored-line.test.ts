import { afterEach, describe, expect, test } from "bun:test";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { clearRestoredLine, markRestoredLine, restoredLineExtension } from "./restored-line.ts";

let view: EditorView | null = null;

afterEach(() => {
  view?.destroy();
  view = null;
});

function mount(doc: string, cursor: number): EditorView {
  const host = document.createElement("div");
  document.body.append(host);
  view = new EditorView({
    parent: host,
    state: EditorState.create({
      doc,
      selection: { anchor: cursor },
      extensions: [restoredLineExtension()],
    }),
  });
  return view;
}

function marked(editor: EditorView): string[] {
  return [
    ...editor.dom.querySelectorAll('.cm-line[data-pane-ade-slot="editor-restored-line"]'),
  ].map((line) => line.textContent ?? "");
}

describe("markRestoredLine", () => {
  test("marks the line the cursor is on and clears it", () => {
    const editor = mount("first\nsecond\nthird", 8);

    markRestoredLine(editor);
    expect(marked(editor)).toEqual(["second"]);

    clearRestoredLine(editor);
    expect(marked(editor)).toEqual([]);
  });

  test("the mark follows its line when text is inserted above it", () => {
    const editor = mount("first\nsecond", 8);
    markRestoredLine(editor);

    editor.dispatch({ changes: { from: 0, insert: "zero\n" } });

    expect(marked(editor)).toEqual(["second"]);
  });
});
