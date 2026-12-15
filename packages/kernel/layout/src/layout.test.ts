import { describe, expect, test } from "bun:test";
import {
  emptyPaneDefinition,
  type LayoutNode,
  layoutTabHolding,
  PaneAdeError,
  type PaneRegistry,
  panesOf,
  type StackNode,
  stackHolding,
  stacksOf,
  type Tab,
} from "@pane-ade/core";
import { openDatabase } from "@pane-ade/db";
import { z } from "zod";
import { KeyedMutex } from "./index.ts";
import {
  createTestServices,
  createTestTables,
  insertPaneRow,
  setStoredRoot,
} from "./test-support.ts";
import {
  appendTabToTree,
  findTabInTree,
  MAX_DEPTH,
  moveTabInTree,
  nestSplitInTree,
  nestTabInTree,
  normalizeLayoutTree,
  removeTabFromTree,
  shiftTabInTree,
  splitBesideInTree,
} from "./tree.ts";

const pane = (paneId: string): LayoutNode => ({
  type: "stack",
  tabs: [{ pane: paneId }],
  active: paneId,
});

describe("nestSplitInTree", () => {
  test("turns the pane's tab into a layout tab of both panes in the direction asked", () => {
    expect(nestSplitInTree(pane("a"), "a", "b", "vertical")).toMatchObject({
      type: "stack",
      active: expect.any(String),
      tabs: [
        {
          id: expect.any(String),
          layout: { type: "split", dir: "vertical", children: [pane("a"), pane("b")] },
        },
      ],
    });
  });

  test("keeps the split inside a stack that has other tabs, not beside it", () => {
    const root: LayoutNode = {
      type: "stack",
      tabs: [{ pane: "a" }, { pane: "c" }],
      active: "a",
    };
    expect(nestSplitInTree(root, "a", "b", "horizontal")).toMatchObject({
      type: "stack",
      tabs: [
        { layout: { type: "split", dir: "horizontal", children: [pane("a"), pane("b")] } },
        { pane: "c" },
      ],
    });
  });
});

describe("appendTabToTree", () => {
  test("creates a leaf for an empty tree", () => {
    expect(appendTabToTree(null, { pane: "a" })).toEqual(pane("a"));
  });

  test("turns a lone pane into a split in the requested direction", () => {
    expect(appendTabToTree(pane("a"), { pane: "b" }, "vertical")).toEqual({
      type: "split",
      dir: "vertical",
      children: [pane("a"), pane("b")],
    });
  });

  test("appends to an existing split without changing its direction", () => {
    const root: LayoutNode = { type: "split", dir: "vertical", children: [pane("a"), pane("b")] };
    expect(appendTabToTree(root, { pane: "c" }, "horizontal")).toEqual({
      type: "split",
      dir: "vertical",
      children: [pane("a"), pane("b"), pane("c")],
    });
  });

  test("does not mutate the input tree", () => {
    const root: LayoutNode = { type: "split", dir: "horizontal", children: [pane("a")] };
    appendTabToTree(root, { pane: "b" });
    expect(root).toEqual({ type: "split", dir: "horizontal", children: [pane("a")] });
  });
});

describe("splitBesideInTree", () => {
  test("wraps a lone pane in a vertical split when splitting down", () => {
    expect(splitBesideInTree(pane("a"), "a", "b", "vertical")).toEqual({
      type: "split",
      dir: "vertical",
      children: [pane("a"), pane("b")],
    });
  });

  test("wraps a lone pane in a horizontal split when splitting right", () => {
    expect(splitBesideInTree(pane("a"), "a", "b", "horizontal")).toEqual({
      type: "split",
      dir: "horizontal",
      children: [pane("a"), pane("b")],
    });
  });

  test("leaves the tree alone when the source pane is absent", () => {
    const root: LayoutNode = {
      type: "split",
      dir: "horizontal",
      children: [pane("a"), pane("c")],
    };
    expect(splitBesideInTree(root, "x", "b", "vertical")).toEqual(root);
  });

  test("inserts directly after the source leaf anywhere in the tree", () => {
    const root: LayoutNode = {
      type: "split",
      dir: "horizontal",
      children: [pane("a"), { type: "split", dir: "vertical", children: [pane("b"), pane("c")] }],
    };
    expect(splitBesideInTree(root, "c", "d", "horizontal")).toEqual({
      type: "split",
      dir: "horizontal",
      children: [
        pane("a"),
        {
          type: "split",
          dir: "vertical",
          children: [
            pane("b"),
            {
              type: "split",
              dir: "horizontal",
              children: [pane("c"), pane("d")],
            },
          ],
        },
      ],
    });
  });

  test("does not mutate the input tree", () => {
    const root: LayoutNode = { type: "split", dir: "horizontal", children: [pane("a")] };
    splitBesideInTree(root, "a", "b", "vertical");
    expect(root).toEqual({ type: "split", dir: "horizontal", children: [pane("a")] });
  });

  test("normalizes away same-direction nesting after a split", () => {
    const root: LayoutNode = { type: "split", dir: "horizontal", children: [pane("a")] };
    const ids = new Set(["a", "b"]);
    expect(normalizeLayoutTree(splitBesideInTree(root, "a", "b", "horizontal"), ids)).toEqual({
      type: "split",
      dir: "horizontal",
      children: [pane("a"), pane("b")],
    });
  });
});

describe("removeTabFromTree", () => {
  test("removing the only pane returns null", () => {
    expect(removeTabFromTree(pane("a"), "a")).toBeNull();
  });

  test("removing one tab keeps the stack and its active tab", () => {
    const tabs: LayoutNode = {
      type: "stack",
      tabs: [{ pane: "a" }, { pane: "b" }, { pane: "c" }],
      active: "c",
    };
    expect(removeTabFromTree(tabs, "a")).toEqual({
      type: "stack",
      tabs: [{ pane: "b" }, { pane: "c" }],
      active: "c",
    });
  });

  test("removing the active tab activates the first remaining tab", () => {
    const tabs: LayoutNode = {
      type: "stack",
      tabs: [{ pane: "a" }, { pane: "b" }, { pane: "c" }],
      active: "b",
    };
    expect(removeTabFromTree(tabs, "b")).toEqual({
      type: "stack",
      tabs: [{ pane: "a" }, { pane: "c" }],
      active: "a",
    });
  });

  test("a split collapses once its stack loses the last tab", () => {
    const root: LayoutNode = {
      type: "split",
      dir: "horizontal",
      children: [{ type: "stack", tabs: [{ pane: "a" }, { pane: "b" }], active: "a" }, pane("c")],
    };
    const afterA = removeTabFromTree(root, "a");
    const afterBoth = afterA && removeTabFromTree(afterA, "b");
    expect(afterBoth).toEqual(pane("c"));
  });

  test("leaves the tree alone when the pane is not present", () => {
    expect(removeTabFromTree(pane("a"), "b")).toEqual(pane("a"));
    const root: LayoutNode = {
      type: "split",
      dir: "horizontal",
      children: [pane("a"), pane("b"), pane("c")],
    };
    expect(removeTabFromTree(root, "missing")).toEqual(root);
  });

  test("collapses a split left with one child", () => {
    const root: LayoutNode = {
      type: "split",
      dir: "horizontal",
      children: [pane("a"), pane("b")],
    };
    expect(removeTabFromTree(root, "b")).toEqual(pane("a"));
  });

  test("prunes nested empty splits", () => {
    const root: LayoutNode = {
      type: "split",
      dir: "vertical",
      children: [
        pane("a"),
        {
          type: "split",
          dir: "horizontal",
          children: [pane("b"), pane("c")],
        },
      ],
    };
    expect(removeTabFromTree(root, "b")).toEqual({
      type: "split",
      dir: "vertical",
      children: [pane("a"), pane("c")],
    });
    expect(removeTabFromTree(root, "a")).toEqual({
      type: "split",
      dir: "horizontal",
      children: [pane("b"), pane("c")],
    });
  });
});

describe("normalizeLayoutTree", () => {
  const ids = new Set(["a", "b", "c", "d"]);

  test("collapses a split with a single child", () => {
    const root: LayoutNode = {
      type: "split",
      dir: "vertical",
      children: [{ type: "split", dir: "horizontal", children: [pane("a"), pane("b")] }],
    };
    expect(normalizeLayoutTree(root, ids)).toEqual({
      type: "split",
      dir: "horizontal",
      children: [pane("a"), pane("b")],
    });
  });

  // The stack a split rides in as its one layout tab; its ids are generated.
  const group = (layout: LayoutNode): LayoutNode => ({
    type: "stack",
    tabs: [{ id: expect.any(String), layout }],
    active: expect.any(String),
  });
  const sideBySide = (...ids: string[]): LayoutNode => ({
    type: "split",
    dir: "horizontal",
    children: ids.map(pane),
  });

  test("wraps a split inside a split of its own direction into a group, never merging it", () => {
    const root: LayoutNode = {
      type: "split",
      dir: "horizontal",
      children: [sideBySide("a", "b"), sideBySide("c", "d")],
    };
    expect(normalizeLayoutTree(root, ids)).toEqual({
      type: "split",
      dir: "horizontal",
      children: [group(sideBySide("a", "b")), group(sideBySide("c", "d"))],
    });
  });

  test("wraps a split child among plain stacks and keeps the order", () => {
    const root: LayoutNode = {
      type: "split",
      dir: "horizontal",
      children: [
        pane("a"),
        sideBySide("b", "c"),
        { type: "split", dir: "vertical", children: [pane("d"), pane("e")] },
      ],
    };
    const tree = normalizeLayoutTree(root, new Set(["a", "b", "c", "d", "e"]));
    expect(tree).toEqual({
      type: "split",
      dir: "horizontal",
      children: [
        pane("a"),
        group(sideBySide("b", "c")),
        group({ type: "split", dir: "vertical", children: [pane("d"), pane("e")] }),
      ],
    });
  });

  test("a stored group is a fixed point: normalizing again changes nothing", () => {
    const root: LayoutNode = {
      type: "split",
      dir: "horizontal",
      children: [{ type: "split", dir: "vertical", children: [pane("a"), pane("b")] }, pane("c")],
    };
    const once = normalizeLayoutTree(root, ids);
    expect(normalizeLayoutTree(once, ids)).toEqual(once);
  });

  test("a group around a split that collapses to one lone pane settles into that pane", () => {
    const root: LayoutNode = {
      type: "split",
      dir: "horizontal",
      children: [pane("c"), { type: "split", dir: "vertical", children: [pane("a")] }],
    };
    expect(normalizeLayoutTree(root, ids)).toEqual({
      type: "split",
      dir: "horizontal",
      children: [pane("c"), pane("a")],
    });
  });

  test("rejects unknown pane ids", () => {
    expect(() => normalizeLayoutTree(pane("ghost"), ids)).toThrow(/unknown pane ghost/);
    expect(() =>
      normalizeLayoutTree(
        { type: "split", dir: "horizontal", children: [pane("a"), pane("ghost")] },
        ids,
      ),
    ).toThrow(/unknown pane ghost/);
  });

  test("rejects splits with no children", () => {
    expect(() =>
      normalizeLayoutTree({ type: "split", dir: "horizontal", children: [] }, ids),
    ).toThrow(/must have children/);
  });

  test("rejects an invalid split direction", () => {
    const root = {
      type: "split",
      dir: "diagonal",
      children: [pane("a")],
    } as unknown as LayoutNode;
    expect(() => normalizeLayoutTree(root, ids)).toThrow(/must be "horizontal" or "vertical"/);
  });

  test("rejects trees nested past the depth limit", () => {
    let root: LayoutNode = pane("a");
    for (let i = 0; i <= MAX_DEPTH; i += 1) {
      root = { type: "split", dir: "horizontal", children: [root] };
    }
    expect(() => normalizeLayoutTree(root, ids)).toThrow(/too deeply nested/);
  });
});

describe("KeyedMutex", () => {
  test("serializes tasks that share a key", async () => {
    const mutex = new KeyedMutex();
    const order: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const first = mutex.run("workspace", async () => {
      order.push("first:start");
      await firstGate;
      order.push("first:end");
    });
    const second = mutex.run("workspace", async () => {
      order.push("second:start");
    });

    await Promise.resolve();
    expect(order).toEqual(["first:start"]);

    releaseFirst();
    await Promise.all([first, second]);
    expect(order).toEqual(["first:start", "first:end", "second:start"]);
  });

  test("runs tasks for different keys concurrently", async () => {
    const mutex = new KeyedMutex();
    const order: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const first = mutex.run("one", async () => {
      order.push("one:start");
      await firstGate;
      order.push("one:end");
    });
    await mutex.run("two", async () => {
      order.push("two:start");
      order.push("two:end");
    });

    expect(order).toEqual(["one:start", "two:start", "two:end"]);
    releaseFirst();
    await first;
    expect(order).toEqual(["one:start", "two:start", "two:end", "one:end"]);
  });

  test("releases the key when a task throws", async () => {
    const mutex = new KeyedMutex();
    await expect(
      mutex.run("key", async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await mutex.run("key", async () => "ok")).toBe("ok");
  });

  test("returns the task result", async () => {
    const mutex = new KeyedMutex();
    expect(await mutex.run("key", async () => 42)).toBe(42);
  });
});

describe("LayoutService.splitPane", () => {
  const registry: PaneRegistry = {
    alpha: emptyPaneDefinition("alpha"),
    beta: {
      type: "beta",
      defaultConfig: {},
      configSchema: z.record(z.string(), z.unknown()),
    },
  };

  async function setup() {
    const db = openDatabase(":memory:");
    await createTestTables(db);
    await insertPaneRow(db, { id: "p_1", surfaceId: "w_1", type: "alpha", config: "{}" });
    await setStoredRoot(db, "w_1", pane("p_1"));
    return db;
  }

  test("splits down by wrapping the source in a vertical split", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const created = await service.splitPane("p_1", "vertical");
      expect(created?.type).toBe("alpha");
      expect(created?.config).toEqual({});
      const createdPane = created?.id as string;
      const root = await service.getLayout("w_1");
      expect(root).toEqual({
        type: "split",
        dir: "vertical",
        children: [pane("p_1"), pane(createdPane)],
      });
    } finally {
      await db.destroy();
    }
  });

  test("a workspace write holding one pane twice is refused and keeps the stored tree", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const twice: LayoutNode = {
        type: "split",
        dir: "horizontal",
        children: [pane("p_1"), pane("p_1")],
      };
      await expect(service.setRoot("w_1", twice)).rejects.toThrow(/tab p_1 more than once/);
      expect(await service.getLayout("w_1")).toEqual(pane("p_1"));
    } finally {
      await db.destroy();
    }
  });

  test("splits right and flattens into a horizontal sibling", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const created = await service.splitPane("p_1", "horizontal");
      const createdPane = created?.id as string;
      const root = await service.getLayout("w_1");
      expect(root).toEqual({
        type: "split",
        dir: "horizontal",
        children: [pane("p_1"), pane(createdPane)],
      });
    } finally {
      await db.destroy();
    }
  });

  test("honors a type and config override", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const created = await service.splitPane("p_1", "horizontal", {
        type: "beta",
        config: { path: "/w/src/target.ts", line: 3 },
      });
      const createdPane = created?.id as string;
      expect(created?.type).toBe("beta");
      expect(created?.config).toEqual({ path: "/w/src/target.ts", line: 3 });
      expect(await service.getLayout("w_1")).toEqual({
        type: "split",
        dir: "horizontal",
        children: [pane("p_1"), pane(createdPane)],
      });
    } finally {
      await db.destroy();
    }
  });

  test("rejects a bad direction and an unknown pane", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      await expect(service.splitPane("p_1", "diagonal" as never)).rejects.toThrow(/must be/);
      expect(await service.splitPane("p_missing", "vertical")).toBeNull();
    } finally {
      await db.destroy();
    }
  });

  test("movePane rearranges the persisted layout", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const second = (await service.splitPane("p_1", "horizontal"))?.id as string;
      const third = (await service.splitPane(second, "horizontal"))?.id as string;
      expect(await service.movePane(third, { targetId: "p_1", zone: "left" })).toBe(true);
      expect(await service.getLayout("w_1")).toEqual({
        type: "split",
        dir: "horizontal",
        children: [pane(third), pane("p_1"), pane(second)],
      });
      expect(await service.movePane("p_1", { targetId: "p_1", zone: "left" })).toBe(false);
      expect(await service.movePane("missing", { targetId: "p_1", zone: "left" })).toBe(false);
    } finally {
      await db.destroy();
    }
  });
  test("stamps new and updated panes with the injected clock", async () => {
    const db = await setup();
    try {
      let now = 1_000;
      const service = createTestServices(db, registry, () => now);
      const created = await service.splitPane("p_1", "vertical");
      expect(created?.createdAt).toBe(1_000);
      expect(created?.updatedAt).toBe(1_000);

      now = 2_000;
      const updated = await service.updatePane(created?.id as string, { sort: 5 });
      expect(updated?.createdAt).toBe(1_000);
      expect(updated?.updatedAt).toBe(2_000);
    } finally {
      await db.destroy();
    }
  });
});

describe("LayoutService with unknown pane types", () => {
  const registry: PaneRegistry = { alpha: emptyPaneDefinition("alpha") };

  async function setup() {
    const db = openDatabase(":memory:");
    await createTestTables(db);
    return db;
  }

  function insertPane(db: ReturnType<typeof openDatabase>) {
    return insertPaneRow(db, {
      id: "p_removed",
      surfaceId: "w_1",
      type: "removed",
      config: '{"legacy":true}',
    });
  }

  test("lists a pane whose pane is gone without throwing", async () => {
    const db = await setup();
    try {
      await insertPane(db);
      const panes = await createTestServices(db, registry).listPanes("w_1");
      expect(panes).toHaveLength(1);
      expect(panes[0]?.type).toBe("removed");
      expect(panes[0]?.config).toEqual({ legacy: true });
    } finally {
      await db.destroy();
    }
  });

  test("still rejects creating an unregistered pane", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      await expect(service.createPane({ surfaceId: "w_1", type: "removed" })).rejects.toThrow(
        PaneAdeError,
      );
    } finally {
      await db.destroy();
    }
  });
});

describe("LayoutService.createPane floating default", () => {
  const registry: PaneRegistry = {
    alpha: emptyPaneDefinition("alpha", { defaultFloating: true }),
    beta: emptyPaneDefinition("beta"),
  };

  async function setup() {
    const db = openDatabase(":memory:");
    await createTestTables(db);
    return db;
  }

  test("a pane type that defaults to floating opens in a float of its own", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const created = await service.createPane({ type: "alpha" });
      expect(created.surfaceId).toStartWith("f_");
      expect(await service.surfaces.kind(created.surfaceId)).toBe("float");
      expect(await service.getLayout(created.surfaceId)).toEqual(pane(created.id));
      expect(await service.getLayout("w_1")).toBeNull();
    } finally {
      await db.destroy();
    }
  });

  test("lets an explicit flag override the default", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const created = await service.createPane({
        surfaceId: "w_1",
        type: "alpha",
        floating: false,
      });
      expect(created.surfaceId).toBe("w_1");
      expect(await service.getLayout("w_1")).toEqual(pane(created.id));
    } finally {
      await db.destroy();
    }
  });

  test("does not float a pane without a default", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const created = await service.createPane({ surfaceId: "w_1", type: "beta" });
      expect(created.surfaceId).toBe("w_1");
      expect(await service.getLayout("w_1")).toEqual(pane(created.id));
    } finally {
      await db.destroy();
    }
  });
});

describe("LayoutService pane config writes", () => {
  const registry: PaneRegistry = {
    counted: {
      type: "counted",
      defaultConfig: { count: 0 },
      configSchema: z.object({ count: z.number() }),
    },
  };

  async function setup() {
    const db = openDatabase(":memory:");
    await createTestTables(db);
    return db;
  }

  test("rejects an invalid config on create and writes nothing", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      await expect(
        service.createPane({ surfaceId: "w_1", type: "counted", config: { count: "x" } }),
      ).rejects.toThrow(/invalid config for pane type "counted"/);
      expect(await service.listPanes("w_1")).toEqual([]);
      expect(await service.getLayout("w_1")).toBeNull();
    } finally {
      await db.destroy();
    }
  });

  test("defaults a missing config on create", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const created = await service.createPane({ surfaceId: "w_1", type: "counted" });
      expect(created.config).toEqual({ count: 0 });
    } finally {
      await db.destroy();
    }
  });

  test("rejects an invalid config on update and keeps the stored config", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const created = await service.createPane({
        surfaceId: "w_1",
        type: "counted",
        config: { count: 1 },
      });
      await expect(service.updatePane(created.id, { config: { count: "x" } })).rejects.toThrow(
        /invalid config for pane type "counted"/,
      );
      expect((await service.getPane(created.id))?.config).toEqual({ count: 1 });
    } finally {
      await db.destroy();
    }
  });

  test("updatePane keeps, sets and clears the title explicitly", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const created = await service.createPane({ surfaceId: "w_1", type: "counted" });
      const tabName = async () =>
        stacksOf(await service.getLayout("w_1"))
          .flatMap((stack) => stack.tabs)
          .find((tab) => "pane" in tab && tab.pane === created.id)?.title;
      expect(await service.renameTab(created.id, "before")).toBe(true);
      expect(await tabName()).toBe("before");
      expect(await service.renameTab(created.id, undefined)).toBe(true);
      expect(await tabName()).toBeUndefined();
    } finally {
      await db.destroy();
    }
  });

  test("naming a pane sets its own name, and clearing it leaves the tab alone", async () => {
    const db = await setup();
    try {
      const service = createTestServices(db, registry);
      const created = await service.createPane({ surfaceId: "w_1", type: "counted" });
      expect(await service.renamePane(created.id, "Notes")).toBe(true);
      expect((await service.getPane(created.id))?.title).toBe("Notes");
      expect(await service.renamePane(created.id, undefined)).toBe(true);
      expect((await service.getPane(created.id))?.title).toBeUndefined();
    } finally {
      await db.destroy();
    }
  });
});

describe("shiftTabInTree", () => {
  const root: LayoutNode = {
    type: "stack",
    tabs: [{ id: "lt", layout: pane("a") }, { pane: "b" }],
    active: "lt",
  };

  test("shifts a layout tab by its own id, and stops at the end", () => {
    const shifted = shiftTabInTree(root, "lt", 1);
    expect(shifted).toEqual({
      type: "stack",
      tabs: [{ pane: "b" }, { id: "lt", layout: pane("a") }],
      active: "lt",
    });
    expect(shiftTabInTree(shifted, "lt", 1)).toEqual(shifted);
  });
});

describe("moveTabInTree", () => {
  const row = (...children: LayoutNode[]): LayoutNode => ({
    type: "split",
    dir: "horizontal",
    children,
  });
  const col = (...children: LayoutNode[]): LayoutNode => ({
    type: "split",
    dir: "vertical",
    children,
  });

  test("a self-drop or unknown pane is a no-op", () => {
    const root = row(pane("a"), pane("b"));
    expect(moveTabInTree(root, "a", "a", "left")).toBe(root);
    expect(moveTabInTree(root, "x", "b", "left")).toBe(root);
    expect(moveTabInTree(root, "a", "x", "center")).toBe(root);
  });

  test("center groups the pane into the target's stack as the next tab", () => {
    const root = row(pane("a"), col(pane("b"), pane("c")));
    expect(moveTabInTree(root, "a", "c", "center")).toEqual(
      col(pane("b"), { type: "stack", tabs: [{ pane: "c" }, { pane: "a" }], active: "a" }),
    );
  });

  test("an edge drop in the parent's direction joins the parent", () => {
    const root = row(pane("a"), pane("b"), pane("c"));
    expect(moveTabInTree(root, "c", "a", "left")).toEqual(row(pane("c"), pane("a"), pane("b")));
    expect(moveTabInTree(root, "a", "b", "right")).toEqual(row(pane("b"), pane("a"), pane("c")));
  });

  test("an edge drop across the parent's direction wraps the target", () => {
    const root = row(pane("a"), pane("b"));
    expect(moveTabInTree(root, "a", "b", "top")).toEqual(col(pane("a"), pane("b")));
    expect(moveTabInTree(root, "a", "b", "bottom")).toEqual(col(pane("b"), pane("a")));
  });

  test("lifting a pane collapses the split it leaves behind", () => {
    const root = row(pane("a"), col(pane("b"), pane("c")));
    const moved = moveTabInTree(root, "b", "a", "left");
    expect(moved).toEqual(row(pane("b"), pane("a"), pane("c")));
    expect(normalizeLayoutTree(moved, new Set(["a", "b", "c"]))).toEqual(
      row(pane("b"), pane("a"), pane("c")),
    );
  });

  test("a lone pane target still splits", () => {
    expect(moveTabInTree(row(pane("a"), pane("b")), "b", "a", "bottom")).toEqual(
      col(pane("a"), pane("b")),
    );
  });

  test("does not mutate the input tree", () => {
    const root = row(pane("a"), col(pane("b"), pane("c")));
    const copy = structuredClone(root);
    moveTabInTree(root, "b", "a", "right");
    moveTabInTree(root, "a", "c", "center");
    expect(root).toEqual(copy);
  });
});

describe("moving a layout tab as one tab", () => {
  const row = (...children: LayoutNode[]): LayoutNode => ({
    type: "split",
    dir: "horizontal",
    children,
  });
  const col = (...children: LayoutNode[]): LayoutNode => ({
    type: "split",
    dir: "vertical",
    children,
  });
  const stackOfTabs = (active: string, ...tabs: Tab[]): StackNode => ({
    type: "stack",
    tabs,
    active,
  });
  // A layout tab holding p and q side by side
  const layoutTab: Tab = { id: "L", layout: row(pane("p"), pane("q")) };
  const layoutStack = stackOfTabs("L", layoutTab);

  test("finds a pane tab or a layout tab at any depth, and nothing for an unknown key", () => {
    const root = row(stackOfTabs("a", { pane: "a" }, layoutTab), pane("c"));
    expect(findTabInTree(root, "a")).toEqual({ pane: "a" });
    expect(findTabInTree(root, "L")).toEqual(layoutTab);
    expect(findTabInTree(root, "p")).toEqual({ pane: "p" });
    expect(findTabInTree(root, "zz")).toBeNull();
  });

  test("moves a layout tab across stacks, beside a pane's edge", () => {
    const root = row(stackOfTabs("a", { pane: "a" }, layoutTab), pane("c"));
    expect(moveTabInTree(root, "L", "c", "left")).toEqual(row(pane("a"), layoutStack, pane("c")));
  });

  test("moves a layout tab into a pane's tab strip, after the target tab", () => {
    const root = row(
      stackOfTabs("a", { pane: "a" }, layoutTab),
      stackOfTabs("c", { pane: "c" }, { pane: "d" }),
    );
    expect(moveTabInTree(root, "L", "c", "tab-after")).toEqual(
      row(pane("a"), stackOfTabs("L", { pane: "c" }, layoutTab, { pane: "d" })),
    );
  });

  test("in-center nests a layout tab with the target as one stack of tabs", () => {
    const root = row(
      stackOfTabs("a", { pane: "a" }, layoutTab),
      stackOfTabs("c", { pane: "c" }, { pane: "d" }),
    );
    const next = moveTabInTree(root, "L", "c", "in-center");
    expect(stackHolding(next, "c")).toEqual(stackOfTabs("L", { pane: "c" }, layoutTab));
    expect(panesOf(next).sort()).toEqual(["a", "c", "d", "p", "q"]);
  });

  test("nest turns the target's tab into a layout tab holding the moved layout tab beside it", () => {
    const root = row(stackOfTabs("a", { pane: "a" }, layoutTab), pane("c"));
    const next = moveTabInTree(root, "L", "c", "nest");
    expect(layoutTabHolding(next, "c")).toMatchObject({
      layout: { type: "split", dir: "horizontal", children: [pane("c"), layoutStack] },
    });
    expect(panesOf(next).sort()).toEqual(["a", "c", "p", "q"]);
  });

  test("a move onto a pane inside the moved layout tab, or an unknown key or target, is a no-op", () => {
    const root = row(stackOfTabs("a", { pane: "a" }, layoutTab), pane("c"));
    expect(moveTabInTree(root, "L", "p", "left")).toBe(root);
    expect(moveTabInTree(root, "L", "q", "tab-after")).toBe(root);
    expect(moveTabInTree(root, "L", "q", "in-center")).toBe(root);
    expect(moveTabInTree(root, "L", "q", "nest")).toBe(root);
    expect(nestTabInTree(root, "L", "p")).toBe(root);
    expect(moveTabInTree(root, "zz", "c", "left")).toBe(root);
    expect(moveTabInTree(root, "L", "zz", "left")).toBe(root);
  });

  test("moving the only tab of a stack leaves no empty stack behind", () => {
    const root = row(layoutStack, pane("c"));
    expect(moveTabInTree(root, "L", "c", "tab-after")).toEqual(
      stackOfTabs("L", { pane: "c" }, layoutTab),
    );
  });

  test("removing a layout tab prunes its emptied stack and the split left with one child", () => {
    expect(removeTabFromTree(row(pane("c"), layoutStack), "L")).toEqual(pane("c"));
    expect(removeTabFromTree(row(pane("c"), col(layoutStack, pane("d"))), "L")).toEqual(
      row(pane("c"), pane("d")),
    );
  });

  test("removing a pane inside a layout tab keeps the layout tab around the rest", () => {
    const root = row(stackOfTabs("a", { pane: "a" }, layoutTab), pane("c"));
    expect(removeTabFromTree(root, "p")).toEqual(
      row(stackOfTabs("a", { pane: "a" }, { pane: "q" }), pane("c")),
    );
  });

  test("appends a layout tab as a new stack", () => {
    expect(appendTabToTree(null, layoutTab)).toEqual(layoutStack);
    expect(appendTabToTree(pane("a"), layoutTab)).toEqual(row(pane("a"), layoutStack));
  });
});
