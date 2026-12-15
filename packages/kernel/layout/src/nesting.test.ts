import { describe, expect, test } from "bun:test";
import {
  isPaneShown,
  type LayoutNode,
  paneOfTab,
  panesOf,
  type StackNode,
  stackHolding,
  stacksOf,
  tabKey,
} from "@pane-ade/core";
import { layoutNodeSchema } from "@pane-ade/core/schema";
import {
  activateInTree,
  addTabToTree,
  moveTabInTree,
  nestTabInTree,
  normalizeLayoutTree,
  removeTabFromTree,
  renameLayoutTabInTree,
  splitBesideInTree,
  unnestPaneInTree,
} from "./tree.ts";

describe("naming a layout tab", () => {
  const tabG = (root: LayoutNode) => stackOnly(root).tabs.find((tab) => "layout" in tab);

  test("names the layout tab around a pane, and null removes the name", () => {
    const named = renameLayoutTabInTree(nested(), "a", "work");
    expect(tabG(named)).toMatchObject({ id: "g", title: "work" });
    expect(layoutNodeSchema.safeParse(named).success).toBe(true);
    expect(tabG(renameLayoutTabInTree(named, "b", null))).not.toHaveProperty("title");
  });

  test("a pane outside every layout tab is a no-op", () => {
    const root = nested();
    expect(renameLayoutTabInTree(root, "x", "nope")).toEqual(root);
    expect(renameLayoutTabInTree(root, "missing", "nope")).toEqual(root);
  });
});

const stack = (ids: string[], active = ids[0] ?? ""): StackNode => ({
  type: "stack",
  tabs: ids.map((pane) => ({ pane })),
  active,
});

function nested(): StackNode {
  return {
    type: "stack",
    tabs: [
      { pane: "x" },
      {
        id: "g",
        layout: { type: "split", dir: "horizontal", children: [stack(["a"]), stack(["b"])] },
      },
    ],
    active: "g",
  };
}

const find = (root: LayoutNode, paneId: string) => stackHolding(root, paneId);

function stackOnly(node: LayoutNode | null): StackNode {
  if (node?.type !== "stack") throw new Error("expected a stack root");
  return node;
}

describe("nesting a pane", () => {
  test("turns the target's tab into a layout tab holding both panes", () => {
    const next = nestTabInTree(stack(["a", "b", "c"], "a"), "b", "a");
    expect(next.type).toBe("stack");
    const root = stackOnly(next);
    expect(root.tabs.map(tabKey)).toHaveLength(2);
    const [layoutTab, other] = root.tabs;
    expect(other).toEqual({ pane: "c" });
    expect(layoutTab && "layout" in layoutTab).toBe(true);
    expect(root.active).toBe(layoutTab ? tabKey(layoutTab) : "");
    expect(panesOf(root).sort()).toEqual(["a", "b", "c"]);
    expect(find(root, "a")).not.toBe(root);
    expect(find(root, "b")).not.toBe(root);
  });

  test("a self-nest or an unknown pane changes nothing", () => {
    const root = stack(["a", "b"]);
    expect(nestTabInTree(root, "a", "a")).toBe(root);
    expect(nestTabInTree(root, "zz", "a")).toBe(root);
  });

  test("the nest drop zone nests, and a nested pane can be nested again", () => {
    const once = moveTabInTree(stack(["a", "b", "c"], "a"), "b", "a", "nest");
    const twice = moveTabInTree(once, "c", "b", "nest");
    expect(panesOf(stackOnly(twice)).sort()).toEqual(["a", "b", "c"]);
    expect(stacksOf(twice).length).toBeGreaterThan(2);
  });
});

describe("inner edge zones", () => {
  test("split inside the tab when the stack has other tabs, on the side of the edge", () => {
    const root = stack(["a", "b", "c"], "a");
    const next = stackOnly(moveTabInTree(root, "b", "a", "in-left"));
    expect(next.tabs.map((tab) => ("pane" in tab ? tab.pane : "layout"))).toEqual(["layout", "c"]);
    const [layoutTab] = next.tabs;
    const nestedStacks = layoutTab && "layout" in layoutTab ? stacksOf(layoutTab.layout) : [];
    expect(nestedStacks.map((s) => panesOf(s))).toEqual([["b"], ["a"]]);
    const bottom = stackOnly(moveTabInTree(root, "b", "a", "in-bottom"));
    const [bottomTab] = bottom.tabs;
    expect(
      bottomTab &&
        "layout" in bottomTab &&
        bottomTab.layout.type === "split" &&
        bottomTab.layout.dir,
    ).toBe("vertical");
  });

  test("split the stack instead when it has no other tab", () => {
    const solo = stack(["a"]);
    const next = moveTabInTree(
      { type: "split", dir: "horizontal", children: [solo, stack(["b"])] },
      "b",
      "a",
      "in-right",
    );
    expect(next.type).toBe("split");
    expect(stacksOf(next).every((s) => s.tabs.every((tab) => "pane" in tab))).toBe(true);
  });

  test("in-center nests the pane as a tab inside the target's tab when the stack has other tabs", () => {
    const root = stack(["a", "b", "c"], "a");
    const next = stackOnly(moveTabInTree(root, "b", "a", "in-center"));
    expect(next.tabs.map((tab) => ("pane" in tab ? tab.pane : "layout"))).toEqual(["layout", "c"]);
    const [layoutTab] = next.tabs;
    if (!layoutTab || !("layout" in layoutTab)) throw new Error("expected a layout tab");
    expect(layoutTab.layout.type).toBe("stack");
    expect(panesOf(layoutTab.layout)).toEqual(["a", "b"]);
    expect(next.active).toBe(layoutTab.id);
    expect(layoutNodeSchema.safeParse(next).success).toBe(true);
    expect(normalizeLayoutTree(next, new Set(["a", "b", "c"]))).toEqual(next);
  });

  test("in-center unnests back to plain tabs", () => {
    const next = moveTabInTree(stack(["a", "b", "c"], "a"), "b", "a", "in-center");
    expect(panesOf(unnestPaneInTree(next, "a")).sort()).toEqual(["a", "b", "c"]);
    expect(stackOnly(unnestPaneInTree(next, "a")).tabs.every((tab) => "pane" in tab)).toBe(true);
  });

  test("in-center is an outer tab when the stack has no other tab", () => {
    const next = stackOnly(moveTabInTree(stack(["a", "b"]), "b", "a", "in-center"));
    expect(next.tabs.every((tab) => "pane" in tab)).toBe(true);
  });

  test("dragging one of two tabs onto the other splits the stack, not a nested tab", () => {
    const next = moveTabInTree(stack(["a", "b"]), "b", "a", "in-right");
    expect(next.type).toBe("split");
    expect(stacksOf(next)).toHaveLength(2);
  });

  test("the outer zones still split the whole stack", () => {
    const next = moveTabInTree(stack(["a", "b", "c"], "a"), "b", "a", "left");
    expect(next.type).toBe("split");
    expect(panesOf(stacksOf(next)[0])).toEqual(["b"]);
  });
});

describe("unnesting a pane", () => {
  test("replaces the layout tab around it by its panes, in order, in the same stack", () => {
    const next = stackOnly(unnestPaneInTree(nested(), "a"));
    expect(next.tabs).toEqual([{ pane: "x" }, { pane: "a" }, { pane: "b" }]);
    expect(next.active).toBe("a");
  });

  test("a pane outside every layout tab is a no-op", () => {
    const root = nested();
    expect(unnestPaneInTree(root, "x")).toEqual(root);
  });

  test("unnests only the innermost layout tab", () => {
    const deep: StackNode = {
      type: "stack",
      tabs: [
        {
          id: "outer",
          layout: {
            type: "split",
            dir: "vertical",
            children: [
              stack(["p"]),
              {
                type: "stack",
                tabs: [
                  { pane: "q" },
                  {
                    id: "inner",
                    layout: {
                      type: "split",
                      dir: "horizontal",
                      children: [stack(["r"]), stack(["s"])],
                    },
                  },
                ],
                active: "inner",
              },
            ],
          },
        },
      ],
      active: "outer",
    };
    const next = unnestPaneInTree(deep, "r");
    expect(find(next, "r")?.tabs.map(tabKey)).toEqual(["q", "r", "s"]);
    expect(find(next, "p")).not.toBe(find(next, "r"));
    expect(next.type === "stack" && next.tabs.map(tabKey)).toEqual(["outer"]);
  });
});

describe("tree operations reach into layout tabs", () => {
  test("stackHolding returns the innermost stack and stacksOf lists nested stacks", () => {
    const root = nested();
    expect(find(root, "x")).toBe(root);
    expect(find(root, "a")?.tabs).toEqual([{ pane: "a" }]);
    expect(stacksOf(root)).toHaveLength(3);
  });

  test("activating a nested pane also brings its layout tab forward", () => {
    const root: StackNode = { ...nested(), active: "x" };
    const next = stackOnly(activateInTree(root, "b"));
    expect(next.active).toBe("g");
    expect(isPaneShown(next, "b")).toBe(true);
    expect(isPaneShown(root, "b")).toBe(false);
  });

  test("isPaneShown is false for an inactive tab of a nested stack", () => {
    const root = activateInTree(addTabToTree(nested(), "a", "c"), "a");
    expect(isPaneShown(root, "a")).toBe(true);
    expect(isPaneShown(root, "c")).toBe(false);
  });

  test("removing a pane collapses a layout tab that is left with one pane into a pane tab", () => {
    const next = stackOnly(removeTabFromTree(nested(), "b"));
    expect(next.tabs).toEqual([{ pane: "x" }, { pane: "a" }]);
    expect(next.active).toBe("a");
  });

  test("removing every pane of a layout tab drops the tab", () => {
    const only: StackNode = {
      type: "stack",
      tabs: [{ pane: "x" }, { id: "g", layout: stack(["a"]) }],
      active: "g",
    };
    const next = stackOnly(removeTabFromTree(only, "a"));
    expect(next.tabs).toEqual([{ pane: "x" }]);
    expect(next.active).toBe("x");
  });

  test("splitting a nested pane splits inside the layout tab", () => {
    const next = stackOnly(splitBesideInTree(nested(), "a", "n", "vertical"));
    expect(next.tabs.map(tabKey)).toEqual(["x", "g"]);
    expect(find(next, "n")).toBeDefined();
    expect(find(next, "n")).not.toBe(next);
  });

  test("a drop beside a nested pane lands inside the layout tab", () => {
    const next = stackOnly(moveTabInTree(nested(), "x", "a", "bottom"));
    expect(next.tabs.map(tabKey)).toEqual(["g"]);
    expect(panesOf(next).sort()).toEqual(["a", "b", "x"]);
  });
});

describe("paneOfTab", () => {
  test("a pane tab names its pane; a layout tab names the pane its first stack shows", () => {
    const root = nested();
    const [pane, layout] = root.tabs;
    expect(pane && paneOfTab(pane)).toBe("x");
    expect(layout && paneOfTab(layout)).toBe("a");
    const shown = unnestPaneInTree(activateInTree(root, "b"), "b");
    expect(shown.type === "stack" && shown.active).toBe("b");
  });
});

describe("normalizing layout tabs", () => {
  const ids = new Set(["x", "a", "b"]);

  test("keeps a valid nested layout", () => {
    const root = nested();
    expect(normalizeLayoutTree(root, ids)).toEqual(root);
  });

  test("settles a layout tab that holds one lone pane into a pane tab and follows the active tab", () => {
    const root: StackNode = {
      type: "stack",
      tabs: [{ pane: "x" }, { id: "g", layout: stack(["a"]) }],
      active: "g",
    };
    expect(normalizeLayoutTree(root, ids)).toEqual(stack(["x", "a"], "a"));
  });

  test("rejects an unknown pane inside a layout tab", () => {
    const root: StackNode = {
      type: "stack",
      tabs: [{ id: "g", layout: stack(["nope"]) }],
      active: "g",
    };
    expect(() => normalizeLayoutTree(root, ids)).toThrow("unknown pane nope");
  });

  test("rejects an active tab that is not one of the tabs", () => {
    expect(() => normalizeLayoutTree({ ...nested(), active: "zz" }, ids)).toThrow("active tab");
  });

  test("rejects a layout tab nested past the depth limit", () => {
    let node: LayoutNode = stack(["a"]);
    const known = new Set(["a"]);
    for (let i = 0; i < 14; i++) {
      known.add(`x${i}`).add(`b${i}`);
      node = {
        type: "stack",
        tabs: [{ id: `g${i}`, layout: node }, { pane: `x${i}` }],
        active: `x${i}`,
      };
      node = {
        type: "split",
        dir: i % 2 ? "horizontal" : "vertical",
        children: [node, stack([`b${i}`])],
      };
    }
    expect(() => normalizeLayoutTree(node, known)).toThrow("too deeply nested");
  });

  test("rejects a pane id held twice, inside a layout tab too", () => {
    const twice: LayoutNode = {
      type: "split",
      dir: "horizontal",
      children: [stack(["x"]), stack(["x", "b"])],
    };
    expect(() => normalizeLayoutTree(twice, ids)).toThrow("tab x more than once");
    const inside: StackNode = {
      type: "stack",
      tabs: [{ pane: "x" }, { id: "g", layout: stack(["a", "x"]) }],
      active: "x",
    };
    expect(() => normalizeLayoutTree(inside, ids)).toThrow("tab x more than once");
  });

  test("rejects a one-pane layout tab whose pane an outer tab holds", () => {
    const root: StackNode = {
      type: "stack",
      tabs: [{ pane: "x" }, { id: "g", layout: stack(["x"]) }],
      active: "x",
    };
    expect(() => normalizeLayoutTree(root, ids)).toThrow("tab x more than once");
  });

  test("rejects a layout tab id held twice", () => {
    const twice: LayoutNode = {
      type: "split",
      dir: "horizontal",
      children: [
        { type: "stack", tabs: [{ id: "g", layout: stack(["a", "b"]) }], active: "g" },
        { type: "stack", tabs: [{ id: "g", layout: stack(["x", "x2"]) }], active: "g" },
      ],
    };
    expect(() => normalizeLayoutTree(twice, new Set([...ids, "x2"]))).toThrow(
      "tab g more than once",
    );
  });
});

describe("the stored layout schema", () => {
  test("accepts a nested layout tab and rejects an active tab that is not a tab", () => {
    expect(layoutNodeSchema.safeParse(nested()).success).toBe(true);
    expect(layoutNodeSchema.safeParse({ ...nested(), active: "zz" }).success).toBe(false);
  });

  test("rejects a tab key held twice: a pane id, or a layout tab id", () => {
    const samePane = { type: "split", dir: "horizontal", children: [stack(["x"]), stack(["x"])] };
    expect(layoutNodeSchema.safeParse(samePane).success).toBe(false);
    const insideTab = { ...nested(), tabs: [{ pane: "a" }, ...nested().tabs.slice(1)] };
    expect(layoutNodeSchema.safeParse(insideTab).success).toBe(false);
    const sameTab = {
      type: "split",
      dir: "horizontal",
      children: [nested(), { ...nested(), tabs: [{ pane: "y" }, nested().tabs[1]] }],
    };
    expect(layoutNodeSchema.safeParse(sameTab).success).toBe(false);
  });

  test("rejects the old paneIds shape", () => {
    expect(layoutNodeSchema.safeParse({ type: "stack", paneIds: ["a"], active: "a" }).success).toBe(
      false,
    );
  });
});
