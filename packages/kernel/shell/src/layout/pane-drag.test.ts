import { describe, expect, test } from "bun:test";
import type { LayoutNode } from "@pane-ade/ui/host";
import { dragSourcePanes, layoutTabPaneIds, sideDropsAllowed } from "./pane-drag.ts";

// The workspace shows a pane `solo`, then a layout tab `split` holding `a` beside `b`, with `c` in
// a nested layout tab inside it.
const root: LayoutNode = {
  type: "stack",
  active: "split",
  tabs: [
    { pane: "solo" },
    {
      id: "split",
      layout: {
        type: "split",
        dir: "horizontal",
        children: [
          { type: "stack", active: "a", tabs: [{ pane: "a" }] },
          {
            type: "stack",
            active: "nested",
            tabs: [
              { pane: "b" },
              { id: "nested", layout: { type: "stack", active: "c", tabs: [{ pane: "c" }] } },
            ],
          },
        ],
      },
    },
  ],
};

describe("layoutTabPaneIds", () => {
  test("lists every pane a layout tab holds, nested tabs included", () => {
    expect(layoutTabPaneIds([root], "split")).toEqual(["a", "b", "c"]);
    expect(layoutTabPaneIds([root], "nested")).toEqual(["c"]);
  });

  test("searches every root, and finds nothing for a pane tab or an unknown id", () => {
    const other: LayoutNode = { type: "stack", active: "x", tabs: [{ pane: "x" }] };
    expect(layoutTabPaneIds([other, null, root], "split")).toEqual(["a", "b", "c"]);
    expect(layoutTabPaneIds([root], "solo")).toEqual([]);
    expect(layoutTabPaneIds([root, undefined], "missing")).toEqual([]);
  });
});

describe("dragSourcePanes", () => {
  test("a whole-group drag takes every pane of the group the source tab names", () => {
    const grouped: LayoutNode = {
      type: "split",
      dir: "horizontal",
      children: [
        { type: "stack", active: "x", tabs: [{ pane: "x" }, { pane: "y" }] },
        { type: "stack", active: "z", tabs: [{ pane: "z" }] },
      ],
    };
    expect(dragSourcePanes({ sourceId: "x", wholeStack: true }, [grouped]).sort()).toEqual([
      "x",
      "y",
    ]);
    expect(dragSourcePanes({ sourceId: "z", wholeStack: true }, [grouped])).toEqual(["z"]);
  });

  test("a whole-group drag of a group takes the panes of its layout tabs too", () => {
    expect(dragSourcePanes({ sourceId: "solo", wholeStack: true }, [root]).sort()).toEqual([
      "a",
      "b",
      "c",
      "solo",
    ]);
  });

  test("a group that opens with a layout tab is named by that tab", () => {
    const opens: LayoutNode = {
      type: "stack",
      active: "g",
      tabs: [
        { id: "g", layout: { type: "stack", active: "p", tabs: [{ pane: "p" }] } },
        { pane: "q" },
      ],
    };
    expect(
      dragSourcePanes({ sourceId: "p", sourceTabId: "g", wholeStack: true }, [opens]).sort(),
    ).toEqual(["p", "q"]);
  });

  test("a pane drag takes only its own pane", () => {
    expect(dragSourcePanes({ sourceId: "b" }, [root])).toEqual(["b"]);
  });

  test("a layout tab drag takes every pane of the tab, led by the source pane", () => {
    expect(dragSourcePanes({ sourceId: "a", sourceTabId: "split" }, [root])).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  test("a layout tab that is not in the roots still takes its source pane", () => {
    expect(dragSourcePanes({ sourceId: "a", sourceTabId: "gone" }, [root])).toEqual(["a"]);
  });
});

describe("sideDropsAllowed", () => {
  const fixedSizeOf = (type: string) => (type === "bar" ? "fit" : undefined);

  test("a drag of ordinary panes may drop on a side or an empty workspace", () => {
    expect(sideDropsAllowed(["terminal", "editor"], fixedSizeOf)).toBe(true);
    expect(sideDropsAllowed([], fixedSizeOf)).toBe(true);
  });

  test("a drag holding a fixed-size pane may not, whichever pane it is", () => {
    expect(sideDropsAllowed(["terminal", "bar"], fixedSizeOf)).toBe(false);
    expect(sideDropsAllowed(["bar"], fixedSizeOf)).toBe(false);
  });

  test("only the fit trait gates the drop; other fixed sizes do not", () => {
    expect(sideDropsAllowed(["chat"], () => "content")).toBe(true);
  });
});
