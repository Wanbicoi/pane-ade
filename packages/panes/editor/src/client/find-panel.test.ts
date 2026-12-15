import { afterEach, describe, expect, test } from "bun:test";
import { getSearchQuery, openSearchPanel, search } from "@codemirror/search";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createFindPanel } from "./find-panel.ts";

const views: EditorView[] = [];

afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
});

function open(doc: string) {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({ doc, extensions: [search({ createPanel: createFindPanel })] }),
  });
  views.push(view);
  openSearchPanel(view);
  const panel = view.dom.querySelector(".pane-ade-find");
  if (!(panel instanceof HTMLElement)) throw new Error("find panel did not open");
  const field = (name: string): HTMLInputElement => {
    const input = panel.querySelector(`input[name=${name}]`);
    if (!(input instanceof HTMLInputElement)) throw new Error(`no ${name} field`);
    return input;
  };
  const button = (label: string): HTMLButtonElement => {
    const found = [...panel.querySelectorAll("button")].find((b) => b.textContent === label);
    if (!found) throw new Error(`no ${label} button`);
    return found;
  };
  const key = (target: HTMLElement, name: string, init: KeyboardEventInit = {}): void => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, ...init }));
  };
  const type = (input: HTMLInputElement, value: string): void => {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  return { view, panel, field, button, key, type };
}

describe("find panel", () => {
  test("carries the shared button and input slots", () => {
    const { panel, field, button } = open("one two");
    expect(button("next").dataset.paneAdeSlot).toBe("button");
    expect(field("search").dataset.paneAdeSlot).toBe("input");
    expect(panel.querySelectorAll("[data-pane-ade-slot]").length).toBeGreaterThan(5);
  });

  test("typing updates the search query", () => {
    const { view, field, type } = open("one two");
    type(field("search"), "two");
    type(field("replace"), "2");
    const query = getSearchQuery(view.state);
    expect(query.search).toBe("two");
    expect(query.replace).toBe("2");
  });

  test("a toggle flips its flag and shows it pressed", () => {
    const { view, button } = open("one two");
    const regexp = button("regexp");
    expect(regexp.getAttribute("aria-pressed")).toBe("false");
    regexp.click();
    expect(getSearchQuery(view.state).regexp).toBe(true);
    expect(regexp.getAttribute("aria-pressed")).toBe("true");
    expect(regexp.dataset.variant).toBe("primary");
  });

  test("Enter steps to the next match and Shift+Enter to the previous", () => {
    const { view, field, type, key } = open("ab ab ab");
    type(field("search"), "ab");
    key(field("search"), "Enter");
    expect(view.state.selection.main.from).toBe(0);
    key(field("search"), "Enter");
    expect(view.state.selection.main.from).toBe(3);
    key(field("search"), "Enter", { shiftKey: true });
    expect(view.state.selection.main.from).toBe(0);
  });

  test("replace and replace all edit the document", () => {
    const { view, field, type, button } = open("ab ab ab");
    type(field("search"), "ab");
    type(field("replace"), "X");
    button("replace").click();
    button("replace").click();
    expect(view.state.doc.toString()).toBe("X ab ab");
    button("replace all").click();
    expect(view.state.doc.toString()).toBe("X X X");
    expect(getSearchQuery(view.state).replace).toBe("X");
  });

  test("Escape closes the panel", () => {
    const { view, field, key } = open("ab");
    key(field("search"), "Escape");
    expect(view.dom.querySelector(".pane-ade-find")).toBeNull();
  });
});
