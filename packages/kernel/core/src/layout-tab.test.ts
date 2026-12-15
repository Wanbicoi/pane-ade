import { describe, expect, test } from "bun:test";
import {
  findLayoutTab,
  type LayoutNode,
  layoutTabDefaultTitle,
  layoutTabHolding,
  steppableStack,
} from "./layout.ts";

const one = (pane: string): LayoutNode => ({ type: "stack", tabs: [{ pane }], active: pane });

const inner: LayoutNode = {
  type: "stack",
  tabs: [
    { pane: "c" },
    { id: "deep", layout: { type: "split", dir: "vertical", children: [one("d"), one("e")] } },
  ],
  active: "c",
};

const root: LayoutNode = {
  type: "stack",
  tabs: [
    { pane: "x" },
    { id: "outer", layout: { type: "split", dir: "horizontal", children: [one("a"), inner] } },
  ],
  active: "x",
};

describe("layoutTabHolding", () => {
  test("finds the innermost layout tab around a pane", () => {
    expect(layoutTabHolding(root, "d")?.id).toBe("deep");
    expect(layoutTabHolding(root, "c")?.id).toBe("outer");
  });

  test("is null for a pane outside every layout tab", () => {
    expect(layoutTabHolding(root, "x")).toBeNull();
    expect(layoutTabHolding(root, "missing")).toBeNull();
    expect(layoutTabHolding(null, "x")).toBeNull();
  });
});

describe("findLayoutTab", () => {
  const dockTab: LayoutNode = {
    type: "stack",
    tabs: [{ id: "docked", layout: one("z") }],
    active: "docked",
  };

  test("finds a layout tab in the workspace root", () => {
    expect(findLayoutTab([root], "outer")?.id).toBe("outer");
  });

  test("finds a layout tab in a later root, such as a dock side", () => {
    expect(findLayoutTab([root, dockTab], "docked")?.id).toBe("docked");
  });

  test("finds a layout tab nested in another", () => {
    expect(findLayoutTab([root], "deep")?.id).toBe("deep");
  });

  test("is undefined for an absent id or a pane key", () => {
    expect(findLayoutTab([root, dockTab], "missing")).toBeUndefined();
    expect(findLayoutTab([root], "x")).toBeUndefined();
  });

  test("skips null and undefined roots", () => {
    expect(findLayoutTab([null, undefined], "outer")).toBeUndefined();
    expect(findLayoutTab([], "outer")).toBeUndefined();
    expect(findLayoutTab([null, root], "outer")?.id).toBe("outer");
  });
});

describe("layoutTabDefaultTitle", () => {
  test("joins the titles of the panes the tab holds", () => {
    const tab = layoutTabHolding(root, "d");
    expect(tab && layoutTabDefaultTitle(tab, (id) => id.toUpperCase())).toBe("D | E");
  });
});

describe("steppableStack", () => {
  test("a pane in a stack of several tabs steps that stack by its own tab", () => {
    const found = steppableStack([root], "c");
    expect(found?.stack).toBe(inner);
    expect(found?.key).toBe("c");
  });

  test("a pane alone in its stack steps the stack around its layout tab", () => {
    const found = steppableStack([root], "a");
    expect(found?.stack).toBe(root);
    expect(found?.key).toBe("outer");
  });

  test("walks out through nested layout tabs to the first stack of several tabs", () => {
    const found = steppableStack([root], "d");
    expect(found?.stack).toBe(inner);
    expect(found?.key).toBe("deep");
  });

  test("none when no stack around the pane has a second tab", () => {
    expect(steppableStack([one("p")], "p")).toBeUndefined();
    expect(steppableStack([root], "missing")).toBeUndefined();
  });
});
