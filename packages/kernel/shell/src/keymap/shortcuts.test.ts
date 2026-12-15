import { describe, expect, test } from "bun:test";
import type { KeymapConfig } from "@pane-ade/core";
import { displaySequence } from "../layout/keymap-rows.tsx";
import { shortcutFor } from "./shortcuts.ts";

const keymap: KeymapConfig = {
  leader: "ctrl+space",
  timeoutMs: 1000,
  bindings: {
    "ctrl+space p": { command: "pane.split" },
    "ctrl+space q": { command: "pane.split", args: { axis: "down" } },
    "ctrl+shift+p": { command: "search.open" },
    "alt+g": { command: "search.toggleWithin", scope: "search" },
  },
};

describe("displaySequence", () => {
  test("writes the leader as <leader>, as the keymap help does", () => {
    expect(displaySequence("ctrl+space p", "ctrl+space")).toBe("<leader> p");
    expect(displaySequence("ctrl+shift+p", "ctrl+space")).toBe("ctrl+shift+p");
  });
});

describe("shortcutFor", () => {
  test("finds the key of an unscoped, argument-free binding", () => {
    expect(shortcutFor(keymap, "pane.split")).toBe("<leader> p");
    expect(shortcutFor(keymap, "search.open")).toBe("ctrl+shift+p");
  });

  test("skips a binding that runs the command with arguments", () => {
    const onlyWithArgs: KeymapConfig = {
      ...keymap,
      bindings: { "ctrl+space q": { command: "pane.split", args: { axis: "down" } } },
    };
    expect(shortcutFor(onlyWithArgs, "pane.split")).toBeUndefined();
  });

  test("a scoped binding counts only for its own scope", () => {
    expect(shortcutFor(keymap, "search.toggleWithin")).toBeUndefined();
    expect(shortcutFor(keymap, "search.toggleWithin", "search")).toBe("alt+g");
    expect(shortcutFor(keymap, "search.toggleWithin", "terminal")).toBeUndefined();
  });

  test("is undefined for an unbound command or no keymap", () => {
    expect(shortcutFor(keymap, "pane.close")).toBeUndefined();
    expect(shortcutFor(null, "pane.split")).toBeUndefined();
  });
});
