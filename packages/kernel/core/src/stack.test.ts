import { describe, expect, test } from "bun:test";
import { panesOf, type Tab, withTabBeside } from "./layout.ts";

const stack = {
  type: "stack" as const,
  tabs: [{ pane: "a" }, { pane: "b" }, { pane: "c" }],
  active: "a",
  header: "left" as const,
};

describe("withTabBeside", () => {
  test("puts the pane before the target tab and activates it", () => {
    expect(withTabBeside(stack, "b", { pane: "x" }, false)).toEqual({
      ...stack,
      tabs: [{ pane: "a" }, { pane: "x" }, { pane: "b" }, { pane: "c" }],
      active: "x",
    });
  });

  test("puts the pane after the target tab and keeps the stack's header", () => {
    expect(withTabBeside(stack, "c", { pane: "x" }, true)).toEqual({
      ...stack,
      tabs: [{ pane: "a" }, { pane: "b" }, { pane: "c" }, { pane: "x" }],
      active: "x",
    });
  });

  test("inserts a layout tab under its own key and activates it", () => {
    const layoutTab: Tab = {
      id: "L",
      layout: { type: "stack", tabs: [{ pane: "x" }], active: "x" },
    };
    expect(withTabBeside(stack, "a", layoutTab, true)).toEqual({
      ...stack,
      tabs: [{ pane: "a" }, layoutTab, { pane: "b" }, { pane: "c" }],
      active: "L",
    });
  });

  test("does not mutate the stack", () => {
    withTabBeside(stack, "a", { pane: "x" }, true);
    expect(panesOf(stack)).toEqual(["a", "b", "c"]);
  });
});
