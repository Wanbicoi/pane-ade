import { type Extension, Prec, type Range, StateEffect } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import {
  activateLink,
  clientState,
  findLinkAt,
  findLinks,
  isActivateGesture,
  isLinkArmed,
  subscribeClient,
} from "@pane-ade/ui";

interface EditorLinkOptions {
  paneType: string;
  sourcePath: () => string | null;
  sourcePaneId: () => string;
}

const linkTheme = EditorView.theme({
  ".cm-pane-ade-link": {
    textDecoration: "underline",
    textUnderlineOffset: "2px",
  },
  "&.cm-pane-ade-link-armed .cm-pane-ade-link": {
    cursor: "pointer",
  },
});

const linkMark = Decoration.mark({
  class: "cm-pane-ade-link",
  attributes: { title: "Ctrl/Cmd-click to open" },
});

// @unit editor.link-decorations Underline links in the visible viewport
// Each visible line goes through the kernel link model, so URLs, file
// paths and configured patterns are underlined by the same rules as in every pane.
function buildLinkDecorations(view: EditorView, paneType: string): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const seenLines = new Set<number>();

  for (const visible of view.visibleRanges) {
    let pos = visible.from;
    while (pos <= visible.to) {
      const line = view.state.doc.lineAt(pos);
      if (!seenLines.has(line.from)) {
        seenLines.add(line.from);
        // @call ui.find-links-configured Find the links on the line
        for (const link of findLinks(line.text, paneType)) {
          ranges.push(linkMark.range(line.from + link.from, line.from + link.to));
        }
      }
      if (line.to >= visible.to) break;
      pos = line.to + 1;
    }
  }

  return Decoration.set(ranges, true);
}

/** NOTE: Sent when the links config changes, so underlines follow it without a scroll or an edit. */
const configChanged = StateEffect.define<null>();

function linkDecorations(paneType: string): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      private links = clientState().config?.sections.links;
      private readonly unsubscribe: () => void;
      private destroyed = false;
      constructor(view: EditorView) {
        this.decorations = buildLinkDecorations(view, paneType);
        this.unsubscribe = subscribeClient((state) => {
          const next = state.config?.sections.links;
          if (next === this.links) return;
          this.links = next;
          // NOTE: A dispatch from inside a store notification must not nest in an update.
          queueMicrotask(() => {
            if (!this.destroyed) view.dispatch({ effects: configChanged.of(null) });
          });
        });
      }
      update(update: ViewUpdate) {
        const refreshed = update.transactions.some((tr) =>
          tr.effects.some((effect) => effect.is(configChanged)),
        );
        if (update.docChanged || update.viewportChanged || refreshed) {
          this.decorations = buildLinkDecorations(update.view, paneType);
        }
      }
      destroy() {
        this.destroyed = true;
        this.unsubscribe();
      }
    },
    { decorations: (value) => value.decorations },
  );
}

// @unit editor.arm-link-modifier Show the pointer cursor only while the link gesture is armed
function armLinkModifier(): Extension {
  return ViewPlugin.fromClass(
    class {
      private readonly view: EditorView;
      private readonly onKey = (event: KeyboardEvent): void => {
        this.view.dom.classList.toggle("cm-pane-ade-link-armed", isLinkArmed(event));
      };
      private readonly onBlur = (): void => {
        this.view.dom.classList.remove("cm-pane-ade-link-armed");
      };
      constructor(view: EditorView) {
        this.view = view;
        this.onKey(new KeyboardEvent("keyup"));
        window.addEventListener("keydown", this.onKey);
        window.addEventListener("keyup", this.onKey);
        window.addEventListener("blur", this.onBlur);
      }
      destroy(): void {
        window.removeEventListener("keydown", this.onKey);
        window.removeEventListener("keyup", this.onKey);
        window.removeEventListener("blur", this.onBlur);
        this.view.dom.classList.remove("cm-pane-ade-link-armed");
      }
    },
  );
}

// @unit editor.link-click-extension Open links from the editor with the configured click or Mod+Enter
// What a link is and does is the kernel link model.
export function linkClickExtension(options: EditorLinkOptions): Extension {
  const openAt = (view: EditorView, pos: number): boolean => {
    const line = view.state.doc.lineAt(pos);
    // @call ui.find-links-configured Find the link under the pointer
    const link = findLinkAt(line.text, options.paneType, pos - line.from);
    if (!link) return false;
    // @call ui.activate-link Run the link's command
    activateLink(link, {
      sourcePaneId: options.sourcePaneId(),
      sourcePath: options.sourcePath(),
    });
    return true;
  };

  return [
    linkTheme,
    armLinkModifier(),
    linkDecorations(options.paneType),
    Prec.highest(
      EditorView.domEventHandlers({
        mousedown(event, view) {
          if (!isActivateGesture(event)) return false;
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (pos === null) return false;
          if (!openAt(view, pos)) return false;
          event.preventDefault();
          return true;
        },
      }),
    ),
    Prec.high(
      keymap.of([
        {
          key: "Mod-Enter",
          run: (view) => openAt(view, view.state.selection.main.head),
        },
      ]),
    ),
  ];
}
