import { describe, expect, test } from "bun:test";
import type { LayoutNode, Tab } from "@pane-ade/core";
import {
  buildGuide,
  type GuideNode,
  type GuideSplit,
  type GuideStack,
  groupPanes,
  sizesWithSibling,
  type Zone,
  zoneDropParams,
} from "./arrange-model.ts";

const stack = (ids: string[], active = ids[0] as string): LayoutNode => ({
  type: "stack",
  tabs: ids.map((pane) => ({ pane })),
  active,
});
const row = (...children: LayoutNode[]): LayoutNode => ({
  type: "split",
  dir: "horizontal",
  children,
});
const column = (...children: LayoutNode[]): LayoutNode => ({
  type: "split",
  dir: "vertical",
  children,
});
const group = (id: string, layout: LayoutNode, ...rest: Tab[]): LayoutNode => ({
  type: "stack",
  tabs: [{ id, layout }, ...rest],
  active: id,
});

function asSplit(node: GuideNode): GuideSplit {
  if (node.type !== "split") throw new Error("not a split");
  return node;
}
function asStack(node: GuideNode | undefined): GuideStack {
  if (node?.type !== "stack") throw new Error("not a stack");
  return node;
}
const sides = (zones: readonly { side: string }[]) => zones.map((entry) => entry.side).sort();
const drops = (zones: readonly { zone: Zone }[]) => zones.map((entry) => entry.zone.drop);

describe("rings", () => {
  test("a lone stack has a ring on every side, each beside its pane", () => {
    const guide = asStack(buildGuide(stack(["a"])));
    expect(sides(guide.rings)).toEqual(["bottom", "left", "right", "top"]);
    expect(drops(guide.rings).map((drop) => [drop.paneId, drop.zone])).toEqual([
      ["a", "left"],
      ["a", "right"],
      ["a", "top"],
      ["a", "bottom"],
    ]);
  });

  test("a root split's ring lands around the whole surface", () => {
    const guide = asSplit(buildGuide(row(stack(["a"]), stack(["b"]))));
    expect(guide.rings.every((entry) => entry.zone.drop.surfaceEdge === true)).toBe(true);
    expect(sides(guide.rings)).toEqual(["bottom", "left", "right", "top"]);
  });

  test("a child owns only the sides across its split: the parallel ones are the split's and the slots", () => {
    const guide = asSplit(buildGuide(row(stack(["a"]), stack(["b"]), stack(["c"]))));
    for (const child of guide.children) {
      expect(sides(child.node.rings)).toEqual(["bottom", "top"]);
    }
  });

  test("a slot between siblings lands beside the neighbour before it, and halves its share", () => {
    const guide = asSplit(buildGuide(row(stack(["a"]), stack(["b"]), stack(["c"]))));
    const slots = guide.children.map((child) => child.slot);
    expect(slots[0]).toBeNull();
    expect(slots[1]?.drop).toEqual({ paneId: "a", zone: "right" });
    expect(slots[1]?.sibling).toEqual({ path: "root", index: 1, neighbour: 0 });
    expect(slots[2]?.drop).toEqual({ paneId: "b", zone: "right" });
  });

  test("a column's slot lands below the neighbour", () => {
    const guide = asSplit(buildGuide(column(stack(["a"]), stack(["b"]))));
    expect(guide.children[1]?.slot?.drop).toEqual({ paneId: "a", zone: "bottom" });
  });

  test("the ends of a same-direction split know the sibling they would halve", () => {
    const guide = asSplit(buildGuide(row(stack(["a"]), stack(["b"]))));
    const left = guide.rings.find((entry) => entry.side === "left");
    const right = guide.rings.find((entry) => entry.side === "right");
    const top = guide.rings.find((entry) => entry.side === "top");
    expect(left?.zone.sibling).toEqual({ path: "root", index: 0, neighbour: 0 });
    expect(right?.zone.sibling).toEqual({ path: "root", index: 2, neighbour: 1 });
    expect(top?.zone.sibling).toBeUndefined();
  });

  test("a group holding a split draws the split's content ring on the layout tab", () => {
    const inner = row(stack(["a"]), stack(["b"]));
    const guide = asStack(buildGuide(group("g", inner)));
    // the group's own gutters land beside the group, the layout tab named
    expect(guide.rings.map((entry) => entry.zone.drop)).toContainEqual({
      paneId: "a",
      zone: "left",
      tabId: "g",
    });
    // the ring inside lands in the layout's own split
    const content = asSplit(guide.nested as GuideNode);
    expect(content.rings.map((entry) => entry.zone.drop)).toContainEqual({
      paneId: "a",
      zone: "in-left",
      tabId: "g",
    });
    expect(content.rings.every((entry) => entry.zone.kind === "content")).toBe(true);
  });

  test("deep frames collapse their rings", () => {
    let tree: LayoutNode = stack(["leaf"]);
    for (let level = 0; level < 5; level += 1) {
      tree = group(`g${level}`, row(tree, stack([`p${level}`])));
    }
    const collapsedAt: boolean[] = [];
    let node: GuideNode | undefined = buildGuide(tree);
    while (node) {
      const rings = node.rings;
      collapsedAt.push(rings.every((entry) => entry.collapsed));
      if (node.type === "split") {
        node = node.children[0]?.node;
      } else node = node.nested ?? undefined;
    }
    expect(collapsedAt[0]).toBe(false);
    expect(collapsedAt.at(-1)).toBe(true);
  });
});

describe("tab groups", () => {
  test("the inner ring and the middle exist only on a group of two or more pane tabs", () => {
    expect(asStack(buildGuide(stack(["a"]))).inner).toEqual([]);
    expect(asStack(buildGuide(stack(["a"]))).center).toBeNull();
    const many = asStack(buildGuide(stack(["a", "b"], "b")));
    expect(many.inner.map((entry) => [entry.zone.drop.paneId, entry.zone.drop.zone])).toEqual([
      ["b", "in-left"],
      ["b", "in-right"],
      ["b", "in-top"],
      ["b", "in-bottom"],
    ]);
    expect(many.center?.drop).toEqual({ paneId: "b", zone: "in-center" });
  });

  test("a group showing a layout tab has no inner ring: its content draws the ring", () => {
    const tree = group("g", row(stack(["a"]), stack(["b"])), { pane: "c" });
    const guide = asStack(buildGuide(tree));
    expect(guide.inner).toEqual([]);
    expect(guide.center).toBeNull();
    expect(guide.nestedTabId).toBe("g");
  });
});

describe("what the user carries", () => {
  test("zones that place beside a carried pane are disabled, the others are not", () => {
    const guide = asSplit(
      buildGuide(row(stack(["a"]), stack(["b"]), stack(["c"])), new Set(["b"])),
    );
    const own = guide.children[1]?.node as GuideStack;
    expect(own.rings.every((entry) => entry.zone.disabled)).toBe(true);
    // the slot after a, and the slot after the carried b, are beside a and b
    expect(guide.children[1]?.slot?.disabled).toBe(false);
    expect(guide.children[2]?.slot?.disabled).toBe(true);
    expect(guide.children[0]?.node.rings.every((entry) => !entry.zone.disabled)).toBe(true);
  });

  test("a group with a tab that is not carried anchors on that tab, so a tab can leave its group", () => {
    const guide = asStack(buildGuide(stack(["a", "b"], "a"), new Set(["a"])));
    expect(guide.anchor).toEqual({ paneId: "b" });
    expect(guide.rings.every((entry) => !entry.zone.disabled)).toBe(true);
  });

  test("the surface edge names a pane that is not carried", () => {
    const guide = asSplit(buildGuide(row(stack(["a"]), stack(["b"])), new Set(["a"])));
    expect(guide.rings[0]?.zone.drop.paneId).toBe("b");
    expect(guide.rings[0]?.zone.disabled).toBe(false);
  });
});

describe("zoneDropParams", () => {
  test("names the target pane, the layout tab and the surface edge only when they are set", () => {
    expect(zoneDropParams({ paneId: "a", zone: "left" })).toEqual({ targetId: "a", zone: "left" });
    expect(zoneDropParams({ paneId: "a", zone: "in-top", tabId: "g" })).toEqual({
      targetId: "a",
      zone: "in-top",
      targetTabId: "g",
    });
    expect(zoneDropParams({ paneId: "a", zone: "top", surfaceEdge: true })).toEqual({
      targetId: "a",
      zone: "top",
      surfaceEdge: true,
    });
  });
});

describe("groups by depth", () => {
  const tree = row(
    stack(["a"]),
    group("g", column(stack(["b"]), group("h", row(stack(["c"]), stack(["d"]))))),
  );

  test("a group's panes include its nested layouts", () => {
    expect(groupPanes(tree, "g").sort()).toEqual(["b", "c", "d"]);
    expect(groupPanes(tree, "h").sort()).toEqual(["c", "d"]);
    expect(groupPanes(tree, "a")).toEqual(["a"]);
  });
});

describe("sizesWithSibling", () => {
  test("the new sibling gets half of its neighbour's share, after it", () => {
    expect(sizesWithSibling([50, 50], 0, 1)).toEqual([25, 25, 50]);
  });

  test("before the neighbour", () => {
    expect(sizesWithSibling([30, 70], 1, 1)).toEqual([30, 35, 35]);
  });

  test("the total is kept", () => {
    const next = sizesWithSibling([20, 30, 50], 2, 3);
    expect(next.reduce((sum, size) => sum + size, 0)).toBe(100);
  });
});
