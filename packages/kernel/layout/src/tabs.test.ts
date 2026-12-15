import { describe, expect, test } from "bun:test";
import {
  emptyPaneDefinition,
  type LayoutNode,
  type PaneDefinition,
  type PaneRegistry,
  stacksOf,
  tabKey,
} from "@pane-ade/core";
import { openDatabase } from "@pane-ade/db";
import { z } from "zod";
import {
  createTestServices,
  createTestTables,
  insertPaneRow,
  paneIdsIn,
  setStoredRoot,
} from "./test-support.ts";
import {
  activateInTree,
  addTabToTree,
  moveTabInTree,
  nestTabInTree,
  outerStackPaneOfTree,
  setStackHeaderInTree,
  shiftTabInTree,
} from "./tree.ts";

describe("LayoutService tabs", () => {
  const registry: PaneRegistry = { alpha: emptyPaneDefinition("alpha") };

  async function setup() {
    const db = openDatabase(":memory:");
    await createTestTables(db);
    await insertPaneRow(db, { id: "p_1", surfaceId: "w_1", type: "alpha", config: "{}" });
    await setStoredRoot(db, "w_1", { type: "stack", tabs: [{ pane: "p_1" }], active: "p_1" });
    return db;
  }

  test("addTab creates a duplicate pane as the active last tab of the stack", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const created = await service.addTab("p_1");
      const id = created?.id as string;
      expect(created?.type).toBe("alpha");
      expect(await service.getLayout("w_1")).toEqual({
        type: "stack",
        tabs: [{ pane: "p_1" }, { pane: id }],
        active: id,
      });
    } finally {
      await db.destroy();
    }
  });

  test("addTab on a workspace stack appends last even when the anchor is not", async () => {
    const db = await setup();
    try {
      await insertPaneRow(db, { id: "p_2", surfaceId: "w_1", type: "alpha", config: "{}" });
      await setStoredRoot(db, "w_1", {
        type: "stack",
        tabs: [{ pane: "p_1" }, { pane: "p_2" }],
        active: "p_1",
      });
      const service = createTestServices(db, registry);
      const id = (await service.addTab("p_1"))?.id as string;
      expect(await service.getLayout("w_1")).toEqual({
        type: "stack",
        tabs: [{ pane: "p_1" }, { pane: "p_2" }, { pane: id }],
        active: id,
      });
    } finally {
      await db.destroy();
    }
  });

  test("a tab is never named by the tab it copies", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, { ...registry, beta: emptyPaneDefinition("beta") });
      const other = await service.addTab("p_1", { type: "beta" });
      const copy = await service.addTab("p_1");
      const tabs = stacksOf(await service.getLayout("w_1")).flatMap((stack) => stack.tabs);
      for (const id of [other?.id, copy?.id]) {
        expect(tabs.some((tab) => "pane" in tab && tab.pane === id)).toBe(true);
        expect(tabs.find((tab) => "pane" in tab && tab.pane === id)?.title).toBeUndefined();
      }
    } finally {
      await db.destroy();
    }
  });

  test("a tab and a split record the pane they were opened from", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const tab = await service.addTab("p_1");
      const split = await service.splitPane("p_1", "horizontal");
      expect([tab?.openedBy, split?.openedBy]).toEqual(["p_1", "p_1"]);
    } finally {
      await db.destroy();
    }
  });

  test("an open request marks the tab it adds", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const tab = await service.addTab("p_1");
      expect(tab?.openedBy).toBe("p_1");
    } finally {
      await db.destroy();
    }
  });

  test("a tab records the pane it was added from as its opener", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const tab = await service.addTab("p_1");
      expect(tab?.openedBy).toBe("p_1");
    } finally {
      await db.destroy();
    }
  });

  test("a split records the pane it was split from as its opener", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const split = await service.splitPane("p_1", "horizontal");
      expect(split?.openedBy).toBe("p_1");
    } finally {
      await db.destroy();
    }
  });

  test("a created pane keeps the opener it names", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const created = await service.createPane({
        surfaceId: "w_1",
        type: "alpha",
        openedBy: "p_1",
      });
      expect(created.openedBy).toBe("p_1");
    } finally {
      await db.destroy();
    }
  });

  test("closing the opening pane leaves the pane it opened, opened by none", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const tab = await service.addTab("p_1");
      await service.removePane("p_1");
      const kept = await service.getPane(tab?.id ?? "");
      expect(kept).not.toBeNull();
      expect(kept && "openedBy" in kept).toBe(false);
    } finally {
      await db.destroy();
    }
  });

  test("createPane refuses an opener that does not exist", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      await expect(
        service.createPane({ surfaceId: "w_1", type: "alpha", openedBy: "p_gone" }),
      ).rejects.toThrow("p_gone");
    } finally {
      await db.destroy();
    }
  });

  test("a duplicate keeps the config its pane type says, and an explicit config is left alone", async () => {
    const db = await setup();
    try {
      const seeded: PaneDefinition<"seeded", { seed?: string; keep?: string }> = {
        type: "seeded",
        defaultConfig: {},
        configSchema: z.object({ seed: z.string().optional(), keep: z.string().optional() }),
        duplicateConfig: ({ seed: _seed, ...kept }) => kept,
      };
      const service = createTestServices(db, { ...registry, seeded });
      const source = await service.createPane({
        surfaceId: "w_1",
        type: "seeded",
        config: { seed: "s1", keep: "k1" },
      });
      const tab = await service.addTab(source.id);
      expect(tab?.config).toEqual({ keep: "k1" });
      const split = await service.splitPane(source.id, "horizontal");
      expect(split?.config).toEqual({ keep: "k1" });
      const explicit = await service.addTab(source.id, { config: { seed: "s2" } });
      expect(explicit?.config).toEqual({ seed: "s2" });
    } finally {
      await db.destroy();
    }
  });

  test("createPane with activate false joins the shown stack and keeps its tab", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const quiet = await service.createPane({
        surfaceId: "w_1",
        type: "alpha",
        activate: false,
      });
      expect(await service.getLayout("w_1")).toEqual({
        type: "stack",
        tabs: [{ pane: "p_1" }, { pane: quiet.id }],
        active: "p_1",
      });
    } finally {
      await db.destroy();
    }
  });

  test("addTab with activate false keeps the stack's tab", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const added = await service.addTab("p_1", { activate: false });
      if (!added) throw new Error("addTab returned no pane");
      expect(await service.getLayout("w_1")).toEqual({
        type: "stack",
        tabs: [{ pane: "p_1" }, { pane: added.id }],
        active: "p_1",
      });
    } finally {
      await db.destroy();
    }
  });

  test("movePane with activate false keeps the target stack's tab", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const other = await service.createPane({ surfaceId: "w_1", type: "alpha" });
      await service.movePane(other.id, { targetId: "p_1", zone: "tab-after" }, { activate: false });
      expect(await service.getLayout("w_1")).toEqual({
        type: "stack",
        tabs: [{ pane: "p_1" }, { pane: other.id }],
        active: "p_1",
      });
    } finally {
      await db.destroy();
    }
  });

  test("activatePane persists the active tab and moveTab persists the order", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const created = await service.addTab("p_1");
      const id = created?.id as string;
      expect(await service.activatePane("p_1")).toBe(true);
      expect(await service.getLayout("w_1")).toEqual({
        type: "stack",
        tabs: [{ pane: "p_1" }, { pane: id }],
        active: "p_1",
      });
      expect(await service.moveTab("p_1", 1)).toBe(true);
      expect(await service.getLayout("w_1")).toEqual({
        type: "stack",
        tabs: [{ pane: id }, { pane: "p_1" }],
        active: "p_1",
      });
      expect(await service.moveTab("p_1", 1)).toBe(false);
    } finally {
      await db.destroy();
    }
  });

  test("movePane with a tab zone moves a pane into another pane's stack", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const other = await service.splitPane("p_1", "horizontal");
      const otherId = other?.id as string;
      expect(await service.movePane("p_1", { targetId: otherId, zone: "tab-after" })).toBe(true);
      expect(await service.getLayout("w_1")).toEqual({
        type: "stack",
        tabs: [{ pane: otherId }, { pane: "p_1" }],
        active: "p_1",
      });
    } finally {
      await db.destroy();
    }
  });

  test("closing the active tab leaves the stack on its first remaining tab", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const created = await service.addTab("p_1");
      await service.removePane(created?.id as string);
      expect(await service.getLayout("w_1")).toEqual({
        type: "stack",
        tabs: [{ pane: "p_1" }],
        active: "p_1",
      });
    } finally {
      await db.destroy();
    }
  });

  test("addTab on an unknown pane does nothing, and on a floating pane adds a tab to its window", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      expect(await service.addTab("missing")).toBeNull();
      const floating = await service.createPane({ type: "alpha", floating: true });
      const added = await service.addTab(floating.id);
      expect(added?.surfaceId).toBe(floating.surfaceId);
      expect(paneIdsIn(stacksOf(await service.getLayout(floating.surfaceId))[0])).toEqual([
        floating.id,
        added?.id as string,
      ]);
    } finally {
      await db.destroy();
    }
  });

  test("setStackHeader stores and clears a per-stack header position", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      expect(await service.setStackHeader("p_1", "left")).toBe(true);
      expect(await service.getLayout("w_1")).toEqual({
        type: "stack",
        tabs: [{ pane: "p_1" }],
        active: "p_1",
        header: "left",
      });
      expect(await service.setStackHeader("p_1", "left")).toBe(false);
      expect(await service.setStackHeader("p_1", null)).toBe(true);
      expect(await service.getLayout("w_1")).toEqual({
        type: "stack",
        tabs: [{ pane: "p_1" }],
        active: "p_1",
      });
      expect(await service.setStackHeader("missing", "top")).toBe(false);
    } finally {
      await db.destroy();
    }
  });

  test("a header override survives adding, closing and moving tabs", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      await service.setStackHeader("p_1", "bottom");
      const added = await service.addTab("p_1");
      await service.moveTab("p_1", 1);
      await service.removePane(added?.id as string);
      expect(await service.getLayout("w_1")).toEqual({
        type: "stack",
        tabs: [{ pane: "p_1" }],
        active: "p_1",
        header: "bottom",
      });
    } finally {
      await db.destroy();
    }
  });
});

const stack = (paneIds: string[], active = paneIds[0] as string): LayoutNode => ({
  type: "stack",
  tabs: paneIds.map((pane) => ({ pane })),
  active,
});

const split = (...children: LayoutNode[]): LayoutNode => ({
  type: "split",
  dir: "horizontal",
  children,
});

describe("addTabToTree", () => {
  test("appends the new pane to the anchor's stack and activates it", () => {
    expect(addTabToTree(stack(["a"]), "a", "b")).toEqual(stack(["a", "b"], "b"));
  });

  test("finds the anchor's stack anywhere in the tree and leaves the others", () => {
    const root = split(stack(["a"]), split(stack(["b", "c"], "c"), stack(["d"])));
    expect(addTabToTree(root, "b", "e")).toEqual(
      split(stack(["a"]), split(stack(["b", "c", "e"], "e"), stack(["d"]))),
    );
  });

  test("an unknown anchor leaves the tree alone", () => {
    const root = stack(["a"]);
    expect(addTabToTree(root, "zzz", "b")).toEqual(stack(["a"]));
  });

  test("does not mutate the input tree", () => {
    const root = stack(["a"]);
    addTabToTree(root, "a", "b");
    expect(root).toEqual(stack(["a"]));
  });
});

describe("activateInTree", () => {
  test("makes the pane the active tab of its stack", () => {
    const root = split(stack(["a", "b"], "a"), stack(["c"]));
    expect(activateInTree(root, "b")).toEqual(split(stack(["a", "b"], "b"), stack(["c"])));
  });

  test("an unknown pane leaves the tree alone", () => {
    const root = stack(["a", "b"], "a");
    expect(activateInTree(root, "zzz")).toEqual(stack(["a", "b"], "a"));
  });
});

describe("shiftTabInTree", () => {
  test("moves a tab one place later", () => {
    expect(shiftTabInTree(stack(["a", "b", "c"], "a"), "a", 1)).toEqual(
      stack(["b", "a", "c"], "a"),
    );
  });

  test("moves a tab one place earlier", () => {
    expect(shiftTabInTree(stack(["a", "b", "c"], "c"), "c", -1)).toEqual(
      stack(["a", "c", "b"], "c"),
    );
  });

  test("stops at either end of the strip", () => {
    expect(shiftTabInTree(stack(["a", "b"]), "a", -1)).toEqual(stack(["a", "b"]));
    expect(shiftTabInTree(stack(["a", "b"]), "b", 1)).toEqual(stack(["a", "b"]));
  });

  test("an unknown pane leaves the tree alone", () => {
    expect(shiftTabInTree(stack(["a", "b"]), "zzz", 1)).toEqual(stack(["a", "b"]));
  });
});

describe("setStackHeaderInTree", () => {
  test("sets the header of the pane's stack and leaves other stacks alone", () => {
    const root = split(stack(["a", "b"]), stack(["c"]));
    expect(setStackHeaderInTree(root, "b", "right")).toEqual(
      split({ ...stack(["a", "b"]), header: "right" } as LayoutNode, stack(["c"])),
    );
  });

  test("null clears the override", () => {
    const root = { ...stack(["a"]), header: "left" } as LayoutNode;
    expect(setStackHeaderInTree(root, "a", null)).toEqual(stack(["a"]));
  });

  test("an unknown pane leaves the tree alone", () => {
    expect(setStackHeaderInTree(stack(["a"]), "zzz", "left")).toEqual(stack(["a"]));
  });

  test("the override is kept when tabs are added, activated and moved", () => {
    const root = { ...stack(["a"]), header: "left" } as LayoutNode;
    const added = addTabToTree(root, "a", "b");
    expect(added).toEqual({
      type: "stack",
      tabs: [{ pane: "a" }, { pane: "b" }],
      active: "b",
      header: "left",
    });
    expect(activateInTree(added, "a")).toMatchObject({ header: "left" });
    expect(shiftTabInTree(added, "a", 1)).toMatchObject({ header: "left" });
  });
});

describe("dropping a tab on another tab", () => {
  test("tab-before reorders within the same stack, activating the dragged tab", () => {
    const root = stack(["a", "b", "c"], "a");
    expect(moveTabInTree(root, "c", "a", "tab-before")).toEqual(stack(["c", "a", "b"], "c"));
  });

  test("tab-after puts the dragged tab behind the target", () => {
    const root = stack(["a", "b", "c"], "a");
    expect(moveTabInTree(root, "a", "b", "tab-after")).toEqual(stack(["b", "a", "c"], "a"));
    expect(moveTabInTree(root, "a", "c", "tab-after")).toEqual(stack(["b", "c", "a"], "a"));
  });

  test("a tab moves into another stack before or after the target tab", () => {
    const root = split(stack(["a", "b"], "a"), stack(["c", "d"], "c"));
    expect(moveTabInTree(root, "b", "d", "tab-before")).toEqual(
      split(stack(["a"], "a"), stack(["c", "b", "d"], "b")),
    );
    expect(moveTabInTree(root, "b", "d", "tab-after")).toEqual(
      split(stack(["a"], "a"), stack(["c", "d", "b"], "b")),
    );
  });

  test("moving the last tab out of a stack removes it and collapses its split", () => {
    const root = split(stack(["a"]), stack(["c", "d"], "c"));
    expect(moveTabInTree(root, "a", "d", "tab-after")).toEqual(stack(["c", "d", "a"], "a"));
  });

  test("the target stack keeps its header override", () => {
    const target = { ...stack(["c"]), header: "left" } as LayoutNode;
    expect(moveTabInTree(split(stack(["a"]), target), "a", "c", "tab-after")).toEqual({
      type: "stack",
      tabs: [{ pane: "c" }, { pane: "a" }],
      active: "a",
      header: "left",
    });
  });

  test("a drop on itself or on an unknown pane leaves the tree alone", () => {
    const root = split(stack(["a", "b"]), stack(["c"]));
    expect(moveTabInTree(root, "a", "a", "tab-before")).toBe(root);
    expect(moveTabInTree(root, "a", "zzz", "tab-after")).toBe(root);
    expect(moveTabInTree(root, "zzz", "a", "tab-after")).toBe(root);
  });
});

describe("dropping a tab beside a layout tab", () => {
  const nested = { id: "g", layout: stack(["m", "n"], "m") };
  const tabs = [{ pane: "b" }, nested];
  const root = split(stack(["a"]), { type: "stack", tabs, active: "b" });

  test("tab-before and tab-after place the dragged tab beside the layout tab, not inside it", () => {
    expect(moveTabInTree(root, "a", "m", "tab-before", { targetTabId: "g" })).toEqual({
      type: "stack",
      tabs: [{ pane: "b" }, { pane: "a" }, nested],
      active: "a",
    });
    expect(moveTabInTree(root, "a", "m", "tab-after", { targetTabId: "g" })).toEqual({
      type: "stack",
      tabs: [{ pane: "b" }, nested, { pane: "a" }],
      active: "a",
    });
  });

  test("a nest into a layout tab is refused", () => {
    expect(moveTabInTree(root, "a", "m", "nest", { targetTabId: "g" })).toBe(root);
  });

  test("in-center makes the dragged tab an inner tab of the layout tab", () => {
    const [outer] = stacksOf(moveTabInTree(root, "a", "m", "in-center", { targetTabId: "g" }));
    const inner = outer?.tabs.find((tab) => "layout" in tab && tab.id !== "g");
    expect(inner && "layout" in inner && inner.layout).toEqual({
      type: "stack",
      tabs: [nested, { pane: "a" }],
      active: "a",
    });
  });

  test("a plain edge lands beside the stack holding the layout tab", () => {
    const next = moveTabInTree(root, "a", "m", "left", { targetTabId: "g" });
    expect(next).toEqual(split(stack(["a"]), { type: "stack", tabs, active: "b" }));
  });

  test("an inner edge adds a stack at that edge of the layout's own split", () => {
    const next = moveTabInTree(root, "a", "m", "in-top", { targetTabId: "g" });
    expect(next).toEqual({
      type: "stack",
      tabs: [
        { pane: "b" },
        {
          id: "g",
          layout: { type: "split", dir: "vertical", children: [stack(["a"]), nested.layout] },
        },
      ],
      active: "g",
    });
  });

  test("an inner edge of a split layout of the same direction joins its children", () => {
    const row = { id: "g", layout: split(stack(["m"]), stack(["n"])) };
    const base = split(stack(["a"]), { type: "stack", tabs: [row], active: "g" });
    const next = moveTabInTree(base, "a", "m", "in-right", { targetTabId: "g" });
    expect(next).toEqual({
      type: "stack",
      tabs: [{ id: "g", layout: split(stack(["m"]), stack(["n"]), stack(["a"])) }],
      active: "g",
    });
  });
});

describe("moving a whole stack", () => {
  const groups = split(stack(["a", "b"], "b"), stack(["c"]), stack(["d", "e"], "d"));

  test("tab zones seat every tab beside the target, keeping the group's active tab", () => {
    expect(moveTabInTree(groups, "a", "c", "tab-after", { wholeStack: true })).toEqual(
      split(stack(["c", "a", "b"], "b"), stack(["d", "e"], "d")),
    );
  });

  test("an edge zone moves the group as a stack of its own, strip position included", () => {
    const left = { ...stack(["a", "b"], "b"), header: "left" } as LayoutNode;
    const root = split(left, stack(["c"]));
    expect(moveTabInTree(root, "b", "c", "right", { wholeStack: true })).toEqual(
      split(stack(["c"]), left),
    );
  });

  test("in-center makes the group's tabs inner tabs of the target", () => {
    const root = split(stack(["a", "b"], "b"), stack(["c", "d"], "c"));
    const [outer] = stacksOf(moveTabInTree(root, "a", "c", "in-center", { wholeStack: true }));
    const inner = outer?.tabs.find((tab) => "layout" in tab);
    expect(inner && "layout" in inner && inner.layout).toEqual(stack(["c", "a", "b"], "b"));
  });

  test("a drop on the group itself, or on a pane inside it, is a no-op", () => {
    expect(moveTabInTree(groups, "a", "b", "left", { wholeStack: true })).toBe(groups);
    expect(moveTabInTree(groups, "a", "a", "tab-after", { wholeStack: true })).toBe(groups);
  });

  test("a group holding a layout tab cannot drop inside that layout tab", () => {
    const withLayout = split(
      { type: "stack", tabs: [{ pane: "a" }, { id: "g", layout: stack(["m", "n"]) }], active: "a" },
      stack(["c"]),
    );
    expect(moveTabInTree(withLayout, "a", "m", "left", { wholeStack: true })).toBe(withLayout);
  });
});

describe("activate: false", () => {
  const silent = { activate: false };

  test("addTabToTree leaves the stack showing its tab", () => {
    expect(addTabToTree(stack(["a", "x"], "x"), "a", "b", silent)).toEqual(
      stack(["a", "x", "b"], "x"),
    );
  });

  test("a tab move leaves the target stack showing its tab", () => {
    const root = split(stack(["a", "x"], "x"), stack(["c"]));
    expect(moveTabInTree(root, "c", "a", "tab-after", silent)).toEqual(stack(["a", "c", "x"], "x"));
  });

  test("a tab move activates the moved pane by default", () => {
    const root = split(stack(["a", "x"], "x"), stack(["c"]));
    expect(moveTabInTree(root, "c", "a", "tab-after")).toEqual(stack(["a", "c", "x"], "c"));
  });

  test("a nest follows the target's tab into the layout tab", () => {
    const shown = split(stack(["a", "x"], "a"), stack(["b"]));
    const [outer] = stacksOf(nestTabInTree(shown, "b", "a", silent));
    const layoutTab = outer?.tabs.find((tab) => "layout" in tab);
    expect(layoutTab).toBeDefined();
    expect(outer?.active).toBe(layoutTab && tabKey(layoutTab));
  });

  test("a nest keeps a hidden tab hidden", () => {
    const hidden = split(stack(["a", "x"], "x"), stack(["b"]));
    expect(stacksOf(nestTabInTree(hidden, "b", "a", silent))[0]?.active).toBe("x");
  });

  test("an in-center move keeps the outer tab", () => {
    const root = split(stack(["a", "x"], "x"), stack(["b"]));
    expect(stacksOf(moveTabInTree(root, "b", "a", "in-center", silent))[0]?.active).toBe("x");
  });

  test("an in-center move keeps the inner stack showing the target", () => {
    const root = split(stack(["a", "x"], "x"), stack(["b"]));
    expect(stacksOf(moveTabInTree(root, "b", "a", "in-center", silent))[1]?.active).toBe("a");
  });
});

describe("outerStackPaneOfTree", () => {
  test("an empty layout has no pane", () => {
    expect(outerStackPaneOfTree(null)).toBeNull();
  });

  test("finds the active tab of the first stack", () => {
    expect(outerStackPaneOfTree(split(stack(["a", "b"], "b"), stack(["c"])))).toBe("b");
  });

  test("stays in the outermost stack instead of going down into a layout tab", () => {
    const nested = { id: "g", layout: stack(["m", "n"], "n") };
    const root: LayoutNode = { type: "stack", tabs: [{ pane: "x" }, nested], active: "g" };
    expect(outerStackPaneOfTree(root)).toBe("x");
  });
});

describe("an edge zone around the whole tree", () => {
  test("joins a root split of the same direction as one more child", () => {
    const root = split(stack(["a"]), stack(["b"]), stack(["c"]));
    expect(moveTabInTree(root, "c", "b", "left", { surfaceEdge: true })).toEqual(
      split(stack(["c"]), stack(["a"]), stack(["b"])),
    );
  });

  test("splits the whole tree when the directions differ", () => {
    const root = split(stack(["a"]), stack(["b"]), stack(["c"]));
    expect(moveTabInTree(root, "c", "a", "top", { surfaceEdge: true })).toEqual({
      type: "split",
      dir: "vertical",
      children: [stack(["c"]), split(stack(["a"]), stack(["b"]))],
    });
  });
});
