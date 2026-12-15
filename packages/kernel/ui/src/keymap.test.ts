import { afterEach, describe, expect, test } from "bun:test";
import type { Pane } from "@pane-ade/core";
import { eventChord, focusedPaneType } from "./keymap.ts";
import { createUiStore } from "./store.ts";

const useStore = createUiStore();

function pane(id: string, type: string): Pane {
  return {
    id,
    surfaceId: "w1",
    type,
    config: {},
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

function key(rawKey: string, init: Partial<KeyboardEvent> = {}): KeyboardEvent {
  return {
    key: rawKey,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    shiftKey: false,
    isComposing: false,
    ...init,
  } as KeyboardEvent;
}

describe("eventChord", () => {
  test("a plain letter is its lowercase key", () => {
    expect(eventChord(key("k"))).toBe("k");
  });

  test("modifiers come in ctrl, alt, meta order before the key", () => {
    expect(eventChord(key("k", { metaKey: true, altKey: true, ctrlKey: true }))).toBe(
      "ctrl+alt+meta+k",
    );
  });

  test("an uppercase letter is a shifted lowercase one", () => {
    expect(eventChord(key("K"))).toBe("shift+k");
    expect(eventChord(key("K", { ctrlKey: true }))).toBe("ctrl+shift+k");
  });

  test("with Alt, a letter is read from its physical key, so a Mac's Option symbol still matches", () => {
    expect(eventChord(key("g", { altKey: true }))).toBe("alt+g");
    expect(eventChord(key("©", { altKey: true, code: "KeyG" }))).toBe("alt+g");
    expect(eventChord(key("G", { altKey: true, shiftKey: true, code: "KeyG" }))).toBe(
      "alt+shift+g",
    );
  });

  test("named keys use the short config names", () => {
    expect(eventChord(key(" ", { ctrlKey: true }))).toBe("ctrl+space");
    expect(eventChord(key("Escape"))).toBe("esc");
    expect(eventChord(key("ArrowLeft"))).toBe("left");
    expect(eventChord(key("PageDown"))).toBe("pagedown");
  });

  test("shift on a named key is reported", () => {
    expect(eventChord(key("Tab", { shiftKey: true }))).toBe("shift+tab");
  });

  test("function keys F1 to F12 are recognised and F13 is not", () => {
    expect(eventChord(key("F5"))).toBe("f5");
    expect(eventChord(key("F12"))).toBe("f12");
    expect(eventChord(key("F13"))).toBeNull();
  });

  test("a bare modifier press is not a chord", () => {
    expect(eventChord(key("Control", { ctrlKey: true }))).toBeNull();
    expect(eventChord(key("Shift", { shiftKey: true }))).toBeNull();
  });

  test("keys with no config name are not chords", () => {
    expect(eventChord(key("Dead"))).toBeNull();
    expect(eventChord(key("CapsLock"))).toBeNull();
  });

  test("input-method composition is ignored", () => {
    expect(eventChord(key("a", { isComposing: true }))).toBeNull();
  });
});

describe("scoped keybinding scope", () => {
  afterEach(() => {
    useStore.setState({ panes: [], surfacePanes: [], focusedPaneId: null });
  });

  test("a focused dock pane supplies the scope", () => {
    useStore.setState({
      panes: [],
      surfacePanes: [pane("d1", "terminal")],
      focusedPaneId: "d1",
    });
    expect(focusedPaneType(useStore.getState())).toBe("terminal");
  });

  test("a focused tiled pane still supplies the scope", () => {
    useStore.setState({
      panes: [pane("p1", "editor")],
      surfacePanes: [pane("d1", "terminal")],
      focusedPaneId: "p1",
    });
    expect(focusedPaneType(useStore.getState())).toBe("editor");
  });
});
