import { type Extension, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";

const mark = Decoration.line({ attributes: { "data-pane-ade-slot": "editor-restored-line" } });

const markLineAt = StateEffect.define<number | null>();

const restoredLine = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, transaction) {
    let next = marks.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(markLineAt)) {
        next = effect.value === null ? Decoration.none : Decoration.set([mark.range(effect.value)]);
      }
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

// @unit editor.restored-line-extension Mark the line a restore landed on
export function restoredLineExtension(): Extension {
  return restoredLine;
}

// @unit editor.mark-restored-line Mark the cursor's line
// The theme draws and fades the mark through the `editor-restored-line` slot.
export function markRestoredLine(view: EditorView): void {
  const line = view.state.doc.lineAt(view.state.selection.main.head).from;
  view.dispatch({ effects: markLineAt.of(line) });
}

// @unit editor.clear-restored-line Take the mark off the line
export function clearRestoredLine(view: EditorView): void {
  view.dispatch({ effects: markLineAt.of(null) });
}
