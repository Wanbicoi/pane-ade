import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  SearchQuery,
  selectMatches,
  setSearchQuery,
} from "@codemirror/search";
import type { EditorView, Panel, ViewUpdate } from "@codemirror/view";

interface Flags {
  caseSensitive: boolean;
  regexp: boolean;
  wholeWord: boolean;
}

const FLAG_LABELS: { label: string; key: keyof Flags }[] = [
  { label: "match case", key: "caseSensitive" },
  { label: "regexp", key: "regexp" },
  { label: "by word", key: "wholeWord" },
];

function slotted<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  slot: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.dataset.paneAdeSlot = slot;
  return element;
}

function textButton(label: string, run: () => void): HTMLButtonElement {
  const button = slotted("button", "button");
  button.type = "button";
  button.textContent = label;
  button.addEventListener("click", run);
  return button;
}

function textField(name: string, placeholder: string, main: boolean): HTMLInputElement {
  const input = slotted("input", "input");
  input.name = name;
  input.placeholder = placeholder;
  input.setAttribute("aria-label", placeholder);
  // NOTE: CodeMirror refocuses the field marked main-field when Ctrl/Cmd+F is pressed again.
  if (main) input.setAttribute("main-field", "true");
  return input;
}

function row(...children: HTMLElement[]): HTMLDivElement {
  const element = document.createElement("div");
  element.append(...children);
  return element;
}

function findKeys(
  view: EditorView,
  fields: { search: HTMLElement; replace: HTMLElement },
  commit: () => void,
): (event: KeyboardEvent) => void {
  return (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeSearchPanel(view);
      return;
    }
    if (event.key !== "Enter") return;
    if (event.target === fields.search) {
      event.preventDefault();
      commit();
      (event.shiftKey ? findPrevious : findNext)(view);
    } else if (event.target === fields.replace) {
      event.preventDefault();
      commit();
      replaceNext(view);
    }
  };
}

// @unit editor.find-in-file Find and replace in the open file with Ctrl/Cmd+F
/**
 * The find panel the editor shows on Ctrl/Cmd+F. Its controls carry the shared `button` and
 * `input` slots, so every theme styles them like the rest of the app.
 */
export function createFindPanel(view: EditorView): Panel {
  const dom = document.createElement("div");
  dom.className = "pane-ade-find";
  const searchField = textField("search", "find", true);
  const replaceField = textField("replace", "replace", false);
  const flags: Flags = { caseSensitive: false, regexp: false, wholeWord: false };

  const commit = (): void => {
    const next = new SearchQuery({
      search: searchField.value,
      replace: replaceField.value,
      ...flags,
    });
    if (!next.eq(getSearchQuery(view.state))) view.dispatch({ effects: setSearchQuery.of(next) });
  };

  const toggles = FLAG_LABELS.map(({ label, key }) => ({
    key,
    button: textButton(label, () => {
      flags[key] = !flags[key];
      paintToggles();
      commit();
    }),
  }));
  const paintToggles = (): void => {
    for (const { key, button } of toggles) {
      button.setAttribute("aria-pressed", String(flags[key]));
      button.dataset.variant = flags[key] ? "primary" : "outline";
    }
  };

  const close = textButton("×", () => closeSearchPanel(view));
  close.dataset.size = "icon";
  close.setAttribute("aria-label", "Close find");

  dom.addEventListener(
    "keydown",
    findKeys(view, { search: searchField, replace: replaceField }, commit),
  );
  searchField.addEventListener("input", commit);
  replaceField.addEventListener("input", commit);
  dom.append(
    row(
      searchField,
      textButton("next", () => findNext(view)),
      textButton("previous", () => findPrevious(view)),
      textButton("all", () => selectMatches(view)),
      ...toggles.map(({ button }) => button),
    ),
    row(
      replaceField,
      textButton("replace", () => replaceNext(view)),
      textButton("replace all", () => replaceAll(view)),
    ),
    close,
  );

  const sync = (query: SearchQuery): void => {
    searchField.value = query.search;
    replaceField.value = query.replace;
    flags.caseSensitive = query.caseSensitive;
    flags.regexp = query.regexp;
    flags.wholeWord = query.wholeWord;
    paintToggles();
  };
  sync(getSearchQuery(view.state));

  return {
    dom,
    top: true,
    mount() {
      searchField.focus();
      searchField.select();
    },
    update(update: ViewUpdate) {
      const query = getSearchQuery(update.state);
      if (!query.eq(getSearchQuery(update.startState))) sync(query);
    },
  };
}
