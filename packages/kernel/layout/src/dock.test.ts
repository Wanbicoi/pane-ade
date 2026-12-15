import { describe, expect, test } from "bun:test";
import {
  type DockConfig,
  emptyPaneDefinition,
  type LayoutNode,
  type PaneRegistry,
  panesOf,
  stacksOf,
  tabKey,
} from "@pane-ade/core";
import { addLogSink, type LogEntry } from "@pane-ade/core/logger";
import { openDatabase } from "@pane-ade/db";
import {
  corruptStoredTree,
  createTestServices,
  createTestTables,
  paneIdsIn,
  setStoredRoot,
  storedNodes,
} from "./test-support.ts";

/** The first stack of a dock side's tree; these tests keep one stack per side. */
const firstStack = (node: LayoutNode | null | undefined) => stacksOf(node)[0] ?? null;

const registry: PaneRegistry = {
  alpha: emptyPaneDefinition("alpha"),
  beta: emptyPaneDefinition("beta"),
  locked: emptyPaneDefinition("locked", { traits: { closable: false } }),
  fixed: emptyPaneDefinition("fixed", { traits: { fixedSize: "fit" } }),
};

type Dock = Awaited<ReturnType<typeof setup>>["dock"];

async function setup() {
  const db = openDatabase(":memory:");
  await createTestTables(db);
  return { db, ...createTestServices(db, registry) };
}

/** A pane row no tree holds, as a crash between the row and its tab would leave behind. */
async function insertOrphan(
  db: Awaited<ReturnType<typeof setup>>["db"],
  surfaceId: string,
  type: string,
) {
  const id = `orphan_${Math.random().toString(36).slice(2)}`;
  await db
    .insertInto("panes")
    .values({ id, surface_id: surfaceId, type, created_at: 1, updated_at: 1 })
    .execute();
  return { id };
}

const config: DockConfig = [
  { side: "left", panes: [{ type: "alpha" }, { type: "beta" }] },
  { side: "top", panes: [{ type: "beta" }] },
];

describe("DockService", () => {
  test("before seeding the dock has no sides", async () => {
    const { db, dock } = await setup();
    try {
      expect(await dock.get()).toEqual({ sides: [] });
    } finally {
      await db.destroy();
    }
  });

  test("seeding creates the panes and one stack per configured side in priority order", async () => {
    const { db, dock } = await setup();
    try {
      expect(await dock.seed(config)).toBe(true);
      const state = await dock.get();
      expect(state.sides.map((entry) => entry.side)).toEqual(["left", "top", "bottom", "right"]);
      const [left, top, bottom, right] = state.sides;
      expect(paneIdsIn(firstStack(left?.root))).toHaveLength(2);
      expect(firstStack(left?.root)?.active).toBe(paneIdsIn(firstStack(left?.root))[0]);
      expect(paneIdsIn(firstStack(top?.root))).toHaveLength(1);
      expect(firstStack(bottom?.root)).toBeNull();
      expect(firstStack(right?.root)).toBeNull();
      const panes = await dock.panes();
      expect(panes.map((pane) => pane.type).sort()).toEqual(["alpha", "beta", "beta"]);
    } finally {
      await db.destroy();
    }
  });

  test("seeding happens once: a second call changes nothing", async () => {
    const { db, dock } = await setup();
    try {
      await dock.seed(config);
      const before = await dock.get();
      expect(await dock.seed([{ side: "bottom", panes: [{ type: "alpha" }] }])).toBe(false);
      expect(await dock.get()).toEqual(before);
      expect(await dock.panes()).toHaveLength(3);
    } finally {
      await db.destroy();
    }
  });

  test("a closed seeded pane leaves its stack and is not seeded back", async () => {
    const { db, dock, removePane } = await setup();
    try {
      await dock.seed(config);
      const top = (await dock.get()).sides.find((entry) => entry.side === "top");
      await removePane(paneIdsIn(firstStack(top?.root))[0] as string);
      const after = await dock.get();
      expect(firstStack(after.sides.find((entry) => entry.side === "top")?.root)).toBeNull();
      expect(await dock.seed(config)).toBe(false);
      expect(
        firstStack((await dock.get()).sides.find((entry) => entry.side === "top")?.root),
      ).toBeNull();
    } finally {
      await db.destroy();
    }
  });

  test("closing the active tab moves the stack to its first remaining pane", async () => {
    const { db, dock, removePane } = await setup();
    try {
      await dock.seed(config);
      const left = firstStack(
        (await dock.get()).sides.find((entry) => entry.side === "left")?.root,
      );
      const paneIds = (paneIdsIn(left) ?? []) as [string, string];
      const [first, second] = paneIds;
      await removePane(first);
      const stack = firstStack(
        (await dock.get()).sides.find((entry) => entry.side === "left")?.root,
      );
      expect(stack).toEqual({ type: "stack", tabs: [{ pane: second }], active: second });
    } finally {
      await db.destroy();
    }
  });

  test("pane types that are not registered are skipped without failing the seed", async () => {
    const { db, dock } = await setup();
    try {
      await dock.seed([{ side: "left", panes: [{ type: "ghost" }, { type: "alpha" }] }]);
      expect(await dock.panes()).toHaveLength(1);
    } finally {
      await db.destroy();
    }
  });

  test("reset runs the cleanup callback for each dock pane and seeds again", async () => {
    const { db, dock } = await setup();
    try {
      await dock.seed(config);
      const oldIds = (await dock.panes()).map((pane) => pane.id).sort();
      const closed: string[] = [];
      await dock.reset([{ side: "bottom", panes: [{ type: "alpha" }] }], async (paneId) => {
        closed.push(paneId);
      });
      expect(closed.sort()).toEqual(oldIds);
      const state = await dock.get();
      expect(state.sides.map((entry) => entry.side)).toEqual(["bottom", "top", "left", "right"]);
      expect(paneIdsIn(firstStack(state.sides[0]?.root))).toHaveLength(1);
      expect(await dock.panes()).toHaveLength(1);
    } finally {
      await db.destroy();
    }
  });

  test("listeners hear about each side on seeding and reset", async () => {
    const { db, dock } = await setup();
    try {
      let notified = 0;
      dock.onChange(() => {
        notified += 1;
      });
      await dock.seed(config);
      await dock.seed(config);
      expect(notified).toBe(4);
      await dock.reset(config, async () => {});
      expect(notified).toBe(8);
    } finally {
      await db.destroy();
    }
  });
});

describe("DockService stack operations", () => {
  async function seeded() {
    const made = await setup();
    await made.dock.seed(config);
    const left = firstStack(
      (await made.dock.get()).sides.find((entry) => entry.side === "left")?.root,
    );
    const paneIds = (paneIdsIn(left) ?? []) as [string, string];
    const [first, second] = paneIds;
    const leftNow = async () =>
      firstStack((await made.dock.get()).sides.find((entry) => entry.side === "left")?.root);
    return { ...made, first, second, leftNow };
  }

  test("activate switches a dock stack's active tab and reports a no-op", async () => {
    const { db, dock, first, second, leftNow } = await seeded();
    try {
      expect(await dock.activatePane(second)).toBe(true);
      expect((await leftNow())?.active).toBe(second);
      expect(await dock.activatePane(second)).toBe(false);
      expect(await dock.activatePane(first)).toBe(true);
    } finally {
      await db.destroy();
    }
  });

  test("moveTab reorders the dock stack and stops at the ends", async () => {
    const { db, dock, first, second, leftNow } = await seeded();
    try {
      expect(await dock.moveTab(first, 1)).toBe(true);
      expect(paneIdsIn(await leftNow())).toEqual([second, first]);
      expect(await dock.moveTab(first, 1)).toBe(false);
    } finally {
      await db.destroy();
    }
  });

  test("setHeader stores and clears the override on a dock stack", async () => {
    const { db, dock, first, leftNow } = await seeded();
    try {
      expect(await dock.setHeader(first, "bottom")).toBe(true);
      expect((await leftNow())?.header).toBe("bottom");
      expect(await dock.setHeader(first, null)).toBe(true);
      expect(await leftNow()).not.toHaveProperty("header");
    } finally {
      await db.destroy();
    }
  });

  test("a pane that is not in the dock changes nothing", async () => {
    const { db, dock } = await seeded();
    try {
      expect(await dock.activatePane("missing")).toBe(false);
      expect(await dock.moveTab("missing", 1)).toBe(false);
      expect(await dock.setHeader("missing", "left")).toBe(false);
    } finally {
      await db.destroy();
    }
  });

  test("changes notify listeners", async () => {
    const { db, dock, second } = await seeded();
    try {
      let notified = 0;
      dock.onChange(() => {
        notified += 1;
      });
      await dock.activatePane(second);
      await dock.activatePane(second);
      expect(notified).toBe(1);
    } finally {
      await db.destroy();
    }
  });
});

describe("closable trait", () => {
  test("assertClosable refuses a pane whose type is not closable", async () => {
    const { db, layout, dock } = await setup();
    try {
      await dock.seed([{ side: "top", panes: [{ type: "locked" }, { type: "alpha" }] }]);
      const panes = await dock.panes();
      const locked = panes.find((pane) => pane.type === "locked");
      const plain = panes.find((pane) => pane.type === "alpha");
      expect(() => layout.assertClosable(locked as NonNullable<typeof locked>)).toThrow(
        /locked.*cannot be closed/,
      );
      expect(() => layout.assertClosable(plain as NonNullable<typeof plain>)).not.toThrow();
    } finally {
      await db.destroy();
    }
  });

  test("a type that declares nothing is closable, and so is an unregistered one", async () => {
    const { db, layout } = await setup();
    try {
      const pane = (type: string) =>
        ({
          id: "p",
          surfaceId: "w",
          type,
          config: {},
          sort: 0,
          createdAt: 0,
          updatedAt: 0,
        }) as const;
      expect(() => layout.assertClosable(pane("alpha"))).not.toThrow();
      expect(() => layout.assertClosable(pane("ghost"))).not.toThrow();
    } finally {
      await db.destroy();
    }
  });
});

describe("DockService size and collapse", () => {
  const sideOf = async (dock: Dock, side: string) =>
    (await dock.get()).sides.find((entry) => entry.side === side);

  async function seeded(seed: DockConfig = config) {
    const made = await setup();
    await made.dock.seed(seed);
    return made;
  }

  test("setSize stores a clamped size and reports a no-op", async () => {
    const { db, dock } = await seeded();
    try {
      expect(await dock.setSize("left", 420)).toBe(true);
      expect((await sideOf(dock, "left"))?.size).toBe(420);
      expect(await dock.setSize("left", 420)).toBe(false);
      expect(await dock.setSize("left", 99999)).toBe(true);
      expect((await sideOf(dock, "left"))?.size).toBe(1200);
    } finally {
      await db.destroy();
    }
  });

  test("a size and collapsed state survive a pane closing in that side", async () => {
    const { db, dock, removePane } = await seeded();
    try {
      await dock.setSize("left", 400);
      await dock.setCollapsed("left", true);
      const left = await sideOf(dock, "left");
      await removePane(paneIdsIn(firstStack(left?.root))[0] as string);
      const after = await sideOf(dock, "left");
      expect(after?.size).toBe(400);
      expect(after?.collapsed).toBe(true);
    } finally {
      await db.destroy();
    }
  });

  test("setCollapsed collapses and expands a side that holds a pane", async () => {
    const { db, dock } = await seeded();
    try {
      expect(await dock.setCollapsed("left", true)).toBe(true);
      expect((await sideOf(dock, "left"))?.collapsed).toBe(true);
      expect(await dock.setCollapsed("left", true)).toBe(false);
      expect(await dock.setCollapsed("left", false)).toBe(true);
      expect((await sideOf(dock, "left"))?.collapsed).toBeFalsy();
    } finally {
      await db.destroy();
    }
  });

  test("collapse is stored as one when folded and as nothing when expanded", async () => {
    const { db, dock } = await seeded();
    const stored = async () =>
      (
        await db
          .selectFrom("surfaces")
          .select("collapsed")
          .where("id", "=", "dock:left")
          .executeTakeFirstOrThrow()
      ).collapsed;
    try {
      await dock.setCollapsed("left", true);
      expect(await stored()).toBe(1);
      await dock.setCollapsed("left", false);
      expect(await stored()).toBeNull();
    } finally {
      await db.destroy();
    }
  });

  test("a side without a pane cannot be collapsed", async () => {
    const { db, dock } = await seeded();
    try {
      expect(await dock.setCollapsed("bottom", true)).toBe(false);
    } finally {
      await db.destroy();
    }
  });

  test("a side holding a fixed-size pane cannot be collapsed", async () => {
    const { db, dock } = await seeded([
      { side: "top", panes: [{ type: "fixed" }] },
      { side: "left", panes: [{ type: "alpha" }] },
    ]);
    try {
      expect(await dock.setCollapsed("top", true)).toBe(false);
      expect(await dock.setCollapsed("left", true)).toBe(true);
    } finally {
      await db.destroy();
    }
  });

  test("toggleCollapse collapses every collapsible side, then expands them again", async () => {
    const { db, dock } = await seeded([
      { side: "top", panes: [{ type: "fixed" }] },
      { side: "left", panes: [{ type: "alpha" }] },
      { side: "right", panes: [{ type: "beta" }] },
    ]);
    try {
      expect(await dock.toggleCollapse()).toBe(true);
      expect((await sideOf(dock, "left"))?.collapsed).toBe(true);
      expect((await sideOf(dock, "right"))?.collapsed).toBe(true);
      expect((await sideOf(dock, "top"))?.collapsed).toBeFalsy();
      expect(await dock.toggleCollapse()).toBe(true);
      expect((await sideOf(dock, "left"))?.collapsed).toBeFalsy();
      expect((await sideOf(dock, "right"))?.collapsed).toBeFalsy();
    } finally {
      await db.destroy();
    }
  });

  test("with one side already collapsed, toggleCollapse collapses the rest first", async () => {
    const { db, dock } = await seeded([
      { side: "left", panes: [{ type: "alpha" }] },
      { side: "right", panes: [{ type: "beta" }] },
    ]);
    try {
      await dock.setCollapsed("left", true);
      await dock.toggleCollapse();
      expect((await sideOf(dock, "right"))?.collapsed).toBe(true);
      expect((await sideOf(dock, "left"))?.collapsed).toBe(true);
    } finally {
      await db.destroy();
    }
  });

  test("toggleCollapse with nothing collapsible does nothing", async () => {
    const { db, dock } = await seeded([{ side: "top", panes: [{ type: "fixed" }] }]);
    try {
      expect(await dock.toggleCollapse()).toBe(false);
    } finally {
      await db.destroy();
    }
  });

  test("changes notify listeners", async () => {
    const { db, dock } = await seeded();
    try {
      let notified = 0;
      dock.onChange(() => {
        notified += 1;
      });
      await dock.setSize("left", 300);
      await dock.setSize("left", 300);
      await dock.setCollapsed("left", true);
      expect(notified).toBe(2);
    } finally {
      await db.destroy();
    }
  });
});

describe("DockService under concurrency and damage", () => {
  const leftOf = async (dock: Dock) =>
    (await dock.get()).sides.find((entry) => entry.side === "left");

  test("simultaneous changes to one side are all kept", async () => {
    const { db, dock } = await setup();
    try {
      await dock.seed(config);
      const first = paneIdsIn(firstStack((await leftOf(dock))?.root))[0] as string;
      await Promise.all([
        dock.setSize("left", 400),
        dock.setCollapsed("left", true),
        dock.setHeader(first, "bottom"),
        dock.setSize("top", 150),
      ]);
      const left = await leftOf(dock);
      expect(left?.size).toBe(400);
      expect(left?.collapsed).toBe(true);
      expect(firstStack(left?.root)?.header).toBe("bottom");
      expect((await dock.get()).sides.find((entry) => entry.side === "top")?.size).toBe(150);
    } finally {
      await db.destroy();
    }
  });

  test("a dock pane that sits in no stack is adopted by the side it names", async () => {
    const { db, dock } = await setup();
    try {
      await dock.seed(config);
      const orphan = await insertOrphan(db, "dock:left", "alpha");
      const left = await leftOf(dock);
      expect(paneIdsIn(firstStack(left?.root))).toHaveLength(3);
      expect(paneIdsIn(firstStack(left?.root))).toContain(orphan.id);
      expect(firstStack(left?.root)?.active).toBe(paneIdsIn(firstStack(left?.root))[0]);
    } finally {
      await db.destroy();
    }
  });

  test("an orphan on a side with no stack gets a stack of its own", async () => {
    const { db, dock } = await setup();
    try {
      await dock.seed([{ side: "right", panes: [] }]);
      const orphan = await insertOrphan(db, "dock:right", "alpha");
      const state = await dock.get();
      expect(state.sides[0]?.side).toBe("right");
      expect(firstStack(state.sides[0]?.root)).toEqual({
        type: "stack",
        tabs: [{ pane: orphan.id }],
        active: orphan.id,
      });
    } finally {
      await db.destroy();
    }
  });

  test("seed reports every pane type it had to skip", async () => {
    const { db, dock } = await setup();
    try {
      const skipped: string[] = [];
      await dock.seed(
        [
          { side: "left", panes: [{ type: "ghost" }, { type: "alpha" }] },
          { side: "top", panes: [{ type: "phantom" }] },
        ],
        { onSkip: (type) => skipped.push(type) },
      );
      expect(skipped).toEqual(["ghost", "phantom"]);
    } finally {
      await db.destroy();
    }
  });
});

describe("DockService writes", () => {
  const stackOfIds = (ids: string[], active = ids[0] ?? ""): LayoutNode => ({
    type: "stack",
    tabs: ids.map((pane) => ({ pane })),
    active,
  });

  /** A seeded dock with four more panes on the left side and two on the right. */
  async function seeded() {
    const env = await setup();
    await env.dock.seed([{ side: "left", panes: [{ type: "alpha" }] }]);
    const make = async (surfaceId: string) =>
      (await env.layout.createPane({ surfaceId, type: "alpha" })).id;
    const extra: string[] = [];
    for (let i = 0; i < 4; i++) extra.push(await make("dock:left"));
    const right = [await make("dock:right"), await make("dock:right")] as [string, string];
    return { ...env, extra, right };
  }

  test("a layout tab set on a side is stored with its panes", async () => {
    const { db, dock, setRoot, right } = await seeded();
    try {
      const [a, b] = right;
      await setRoot("dock:right", {
        type: "stack",
        tabs: [{ id: "g", layout: stackOfIds([a, b]) }],
        active: "g",
      });
      const stored = (await dock.get()).sides.find((entry) => entry.side === "right");
      expect(stacksOf(stored?.root)[0]?.tabs.map(tabKey)).toEqual(["g"]);
    } finally {
      await db.destroy();
    }
  });

  test("a layout tab id held by two sides is refused and the stored dock is unchanged", async () => {
    const { db, dock, setRoot, extra, right } = await seeded();
    try {
      const [c, d] = extra as [string, string, string, string];
      await setRoot("dock:right", {
        type: "stack",
        tabs: [{ id: "g", layout: stackOfIds(right) }],
        active: "g",
      });
      const before = await dock.get();
      await expect(
        setRoot("dock:left", {
          type: "stack",
          tabs: [{ id: "g", layout: stackOfIds([c, d]) }],
          active: "g",
        }),
      ).rejects.toThrow(/tab g more than once/);
      expect(await dock.get()).toEqual(before);
    } finally {
      await db.destroy();
    }
  });

  test("a pane the side does not hold is refused and the stored dock is unchanged", async () => {
    const { db, dock, setRoot, extra } = await seeded();
    try {
      const before = await dock.get();
      await expect(setRoot("dock:right", stackOfIds(["ghost"]))).rejects.toThrow(
        /unknown pane ghost/,
      );
      await expect(setRoot("dock:right", stackOfIds([extra[0] as string]))).rejects.toThrow(
        /unknown pane/,
      );
      expect(await dock.get()).toEqual(before);
    } finally {
      await db.destroy();
    }
  });

  test("the next write collapses and settles a stored tree the load left as it was", async () => {
    const { db, dock, extra } = await seeded();
    try {
      const [a, b] = extra as [string, string];
      const left = (await dock.get()).sides.find((entry) => entry.side === "left");
      const others = panesOf(left?.root).filter((id) => id !== b);
      const loose: LayoutNode = {
        type: "split",
        dir: "vertical",
        children: [
          {
            type: "stack",
            tabs: [...others.map((pane) => ({ pane })), { id: "g", layout: stackOfIds([b]) }],
            active: others[0] ?? a,
          },
        ],
      };
      await setStoredRoot(db, "dock:left", loose);
      await dock.setHeader(a, "bottom");
      const settled = (await dock.get()).sides.find((entry) => entry.side === "left");
      expect(settled?.root?.type).toBe("stack");
      expect(stacksOf(settled?.root)[0]?.tabs.map(tabKey)).toEqual([...others, b]);
    } finally {
      await db.destroy();
    }
  });
});

describe("DockService.addTab", () => {
  const stackOf = async (dock: Dock, side: string) =>
    firstStack((await dock.get()).sides.find((entry) => entry.side === side)?.root);

  test("adds a duplicate of the anchor right after it and makes it the active tab", async () => {
    const { db, layout, dock } = await setup();
    try {
      await dock.seed([{ side: "left", panes: [{ type: "alpha" }, { type: "beta" }] }]);
      const [a, b] = (paneIdsIn(await stackOf(dock, "left")) ?? []) as [string, string];
      const added = await dock.addTab(a);
      expect(added?.type).toBe("alpha");
      expect(added?.surfaceId).toBe("dock:left");
      expect(paneIdsIn(await stackOf(dock, "left"))).toEqual([a, added?.id as string, b]);
      expect((await stackOf(dock, "left"))?.active).toBe(added?.id);
      expect(await layout.getPane(added?.id as string)).not.toBeNull();
    } finally {
      await db.destroy();
    }
  });

  test("honors a type override", async () => {
    const { db, dock } = await setup();
    try {
      await dock.seed([{ side: "left", panes: [{ type: "alpha" }] }]);
      const a = paneIdsIn(await stackOf(dock, "left"))[0] as string;
      expect((await dock.addTab(a, { type: "beta" }))?.type).toBe("beta");
      await expect(dock.addTab(a, { type: "ghost" })).rejects.toThrow(/unknown pane type/);
    } finally {
      await db.destroy();
    }
  });

  async function seededAnchor() {
    const ctx = await setup();
    await ctx.dock.seed([{ side: "left", panes: [{ type: "alpha" }] }]);
    const anchor = paneIdsIn(await stackOf(ctx.dock, "left"))[0] as string;
    return { ...ctx, anchor };
  }

  test("a tab added to the dock is never named by the tab it copies", async () => {
    const { db, dock, anchor } = await seededAnchor();
    try {
      const other = await dock.addTab(anchor, { type: "beta" });
      const copy = await dock.addTab(anchor);
      const tabs = (await stackOf(dock, "left"))?.tabs ?? [];
      for (const id of [other?.id, copy?.id]) {
        expect(tabs.some((tab) => "pane" in tab && tab.pane === id)).toBe(true);
        expect(tabs.find((tab) => "pane" in tab && tab.pane === id)?.title).toBeUndefined();
      }
    } finally {
      await db.destroy();
    }
  });

  test("a fixed-size pane cannot hold tabs", async () => {
    const { db, dock } = await setup();
    try {
      await dock.seed([{ side: "top", panes: [{ type: "fixed" }] }]);
      const f = paneIdsIn(await stackOf(dock, "top"))[0] as string;
      await expect(dock.addTab(f)).rejects.toThrow(/fixed-size pane cannot hold tabs/);
    } finally {
      await db.destroy();
    }
  });

  test("a fixed-size pane is alone on its side: no drop, split or tab joins it", async () => {
    const { db, dock } = await setup();
    try {
      await dock.seed([
        { side: "top", panes: [{ type: "fixed" }] },
        { side: "left", panes: [{ type: "alpha" }] },
      ]);
      const [f] = paneIdsIn(await stackOf(dock, "top"));
      const [a] = paneIdsIn(await stackOf(dock, "left"));
      if (f === undefined || a === undefined) throw new Error("the seed placed no panes");
      const alone = /is alone on the top dock side/;
      await expect(dock.placePane(a, { side: "top" })).rejects.toThrow(alone);
      await expect(dock.placePane(a, { targetId: f, zone: "right" })).rejects.toThrow(alone);
      await expect(dock.placePane(a, { targetId: f, zone: "nest" })).rejects.toThrow(alone);
      expect(paneIdsIn(await stackOf(dock, "top"))).toEqual([f]);
    } finally {
      await db.destroy();
    }
  });

  test("creating a pane on a side holding a fixed-size pane is refused and leaves nothing", async () => {
    const { db, dock, createPane, listPanes } = await setup();
    try {
      await dock.seed([{ side: "top", panes: [{ type: "fixed" }] }]);
      const [f] = paneIdsIn(await stackOf(dock, "top"));
      await expect(createPane({ surfaceId: "dock:top", type: "alpha" })).rejects.toThrow(
        /is alone on the top dock side/,
      );
      expect((await listPanes("dock:top")).map((pane) => pane.id)).toEqual([f as string]);
      expect(paneIdsIn(await stackOf(dock, "top"))).toEqual([f as string]);
    } finally {
      await db.destroy();
    }
  });

  test("a pane created on an occupied side is the active tab of its first stack", async () => {
    const { db, dock, createPane } = await setup();
    try {
      await dock.seed([{ side: "left", panes: [{ type: "alpha" }] }]);
      const [a] = paneIdsIn(await stackOf(dock, "left"));
      const created = await createPane({ surfaceId: "dock:left", type: "beta" });
      expect(await stackOf(dock, "left")).toEqual({
        type: "stack",
        tabs: [{ pane: a as string }, { pane: created.id }],
        active: created.id,
      });
    } finally {
      await db.destroy();
    }
  });

  test("a fixed-size pane stays in the dock", async () => {
    const { db, dock, movePane } = await setup();
    try {
      await dock.seed([{ side: "top", panes: [{ type: "fixed" }] }]);
      const [f] = paneIdsIn(await stackOf(dock, "top"));
      if (f === undefined) throw new Error("the seed placed no pane");
      await expect(movePane(f, { surfaceId: "w_1" })).rejects.toThrow(
        /fixed pane stays in the dock/,
      );
    } finally {
      await db.destroy();
    }
  });

  test("an unknown pane adds nothing", async () => {
    const { db, dock } = await setup();
    try {
      await dock.seed([{ side: "left", panes: [{ type: "alpha" }] }]);
      expect(await dock.addTab("missing")).toBeNull();
    } finally {
      await db.destroy();
    }
  });
});

describe("DockService seeding with adoption", () => {
  test("a seed entry adopts an existing tiled pane of its type instead of creating one", async () => {
    const { db, layout, dock, surfaces } = await setup();
    try {
      const existing = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const other = await layout.createPane({ surfaceId: "w_1", type: "beta" });
      await dock.seed([{ side: "left", panes: [{ type: "alpha" }, { type: "beta" }] }], {
        adopt: { workspaceId: "w_1" },
      });
      const left = firstStack(
        (await dock.get()).sides.find((entry) => entry.side === "left")?.root,
      );
      expect(paneIdsIn(left)).toEqual([existing.id, other.id]);
      expect((await layout.getPane(existing.id))?.surfaceId).toBe("dock:left");
      expect((await surfaces.get("w_1"))?.root).toBeNull();
      expect(await dock.panes()).toHaveLength(2);
    } finally {
      await db.destroy();
    }
  });

  test("prefers the given workspace, leaves other workspaces' panes, and skips floating ones", async () => {
    const { db, layout, dock } = await setup();
    try {
      const inW1 = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      const inW2 = await layout.createPane({ surfaceId: "w_2", type: "alpha" });
      await layout.createPane({ type: "beta", floating: true });
      await dock.seed([{ side: "left", panes: [{ type: "alpha" }, { type: "beta" }] }], {
        adopt: { workspaceId: "w_2" },
      });
      const left = firstStack(
        (await dock.get()).sides.find((entry) => entry.side === "left")?.root,
      );
      expect(paneIdsIn(left)[0]).toBe(inW2.id);
      expect(paneIdsIn(left)).toHaveLength(2);
      expect((await layout.getPane(inW1.id))?.surfaceId).toBe("w_1");
      const created = paneIdsIn(left)[1] as string;
      expect((await layout.getPane(created))?.type).toBe("beta");
    } finally {
      await db.destroy();
    }
  });

  test("with adoption off nothing is taken from a workspace", async () => {
    const { db, layout, dock } = await setup();
    try {
      const existing = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await dock.seed([{ side: "left", panes: [{ type: "alpha" }] }], { adopt: "off" });
      expect((await layout.getPane(existing.id))?.surfaceId).toBe("w_1");
      expect(await dock.panes()).toHaveLength(1);
    } finally {
      await db.destroy();
    }
  });

  test("adoption set to any takes a pane from another workspace", async () => {
    const { db, layout, dock } = await setup();
    try {
      const existing = await layout.createPane({ surfaceId: "w_2", type: "alpha" });
      await dock.seed([{ side: "left", panes: [{ type: "alpha" }] }], { adopt: "any" });
      expect((await layout.getPane(existing.id))?.surfaceId).toBe("dock:left");
      expect(await dock.panes()).toHaveLength(1);
    } finally {
      await db.destroy();
    }
  });

  test("a reset never adopts, even if seeding adopted the first time", async () => {
    const { db, layout, dock } = await setup();
    try {
      await dock.seed([{ side: "left", panes: [{ type: "alpha" }] }], { adopt: "any" });
      const stray = await layout.createPane({ surfaceId: "w_1", type: "alpha" });
      await dock.reset([{ side: "left", panes: [{ type: "alpha" }] }], async () => {});
      expect((await layout.getPane(stray.id))?.surfaceId).toBe("w_1");
    } finally {
      await db.destroy();
    }
  });
});

describe("DockService with unreadable sides", () => {
  test("a boot seed leaves a dock whose four sides are all unreadable as it is", async () => {
    const { db, dock, surfaces } = await setup();
    try {
      await dock.seed(config);
      const ids = (await surfaces.readAll())
        .map((read) => read.surface.id)
        .filter((id) => id.startsWith("dock:"));
      expect(ids).toHaveLength(4);
      for (const id of ids) await corruptStoredTree(db, id);
      const stored = await db.selectFrom("surfaces").selectAll().orderBy("id").execute();
      const storedRows = await storedNodes(db);
      const logged: LogEntry[] = [];
      const off = addLogSink((entry) => logged.push(entry));
      expect(await dock.seed(config)).toBe(false);
      await dock.heal();
      off();
      const errors = logged.filter((entry) => entry.level === "error").map((e) => e.message);
      for (const id of ids) {
        expect(errors.some((m) => m.includes(id) && m.includes("reset the dock"))).toBe(true);
      }
      expect(await db.selectFrom("surfaces").selectAll().orderBy("id").execute()).toEqual(stored);
      expect(await storedNodes(db)).toBe(storedRows);
    } finally {
      await db.destroy();
    }
  });
});

describe("DockService splits", () => {
  const sideRoot = async (dock: Dock, side: string) =>
    (await dock.get()).sides.find((entry) => entry.side === side)?.root;

  test("dropping on a pane's bottom edge splits the side into a vertical tree", async () => {
    const { db, dock } = await setup();
    try {
      await dock.seed(config);
      const [first = "", second = ""] = paneIdsIn(firstStack(await sideRoot(dock, "left"))) ?? [];
      await dock.placePane(second, { targetId: first, zone: "bottom" });
      expect(await sideRoot(dock, "left")).toEqual({
        type: "split",
        dir: "vertical",
        children: [
          { type: "stack", tabs: [{ pane: first }], active: first },
          { type: "stack", tabs: [{ pane: second }], active: second },
        ],
      });
    } finally {
      await db.destroy();
    }
  });

  test("a pane from another side lands in a split beside the target", async () => {
    const { db, dock } = await setup();
    try {
      await dock.seed(config);
      const [first = ""] = paneIdsIn(firstStack(await sideRoot(dock, "left"))) ?? [];
      const top = paneIdsIn(firstStack(await sideRoot(dock, "top")))[0] ?? "";
      await dock.placePane(top, { targetId: first, zone: "right" });
      expect(await sideRoot(dock, "top")).toBeNull();
      const root = await sideRoot(dock, "left");
      expect(root?.type).toBe("split");
      expect(stacksOf(root).flatMap((stack) => paneIdsIn(stack))).toContain(top);
    } finally {
      await db.destroy();
    }
  });

  test("splitting a pane inside a same-direction split adds a sibling, not a nest", async () => {
    const { db, dock, splitPane } = await setup();
    try {
      await dock.seed([
        { side: "left", split: "vertical", panes: [{ type: "alpha" }, { type: "beta" }] },
      ]);
      const [first = "", second = ""] = stacksOf(await sideRoot(dock, "left")).flatMap(paneIdsIn);
      const created = await splitPane(first, "vertical");
      const root = await sideRoot(dock, "left");
      expect(root?.type === "split" && root.children).toHaveLength(3);
      expect(root).toMatchObject({ type: "split", dir: "vertical" });
      expect(stacksOf(root).flatMap(paneIdsIn)).toEqual([first, created?.id ?? "", second]);
    } finally {
      await db.destroy();
    }
  });

  test("closing a pane of a split collapses the split back to a stack", async () => {
    const { db, dock, removePane } = await setup();
    try {
      await dock.seed(config);
      const [first = "", second = ""] = paneIdsIn(firstStack(await sideRoot(dock, "left"))) ?? [];
      await dock.placePane(second, { targetId: first, zone: "bottom" });
      await removePane(second);
      expect(await sideRoot(dock, "left")).toEqual({
        type: "stack",
        tabs: [{ pane: first }],
        active: first,
      });
    } finally {
      await db.destroy();
    }
  });

  test("tab edits reach a stack inside a split", async () => {
    const { db, dock } = await setup();
    try {
      await dock.seed(config);
      const [first = "", second = ""] = paneIdsIn(firstStack(await sideRoot(dock, "left"))) ?? [];
      await dock.placePane(second, { targetId: first, zone: "bottom" });
      await dock.setHeader(second, "bottom");
      const stacks = stacksOf(await sideRoot(dock, "left"));
      expect(stacks.find((stack) => paneIdsIn(stack).includes(second))?.header).toBe("bottom");
    } finally {
      await db.destroy();
    }
  });
});

describe("DockService split seed", () => {
  test("a side with split seeds one stack per pane in a split", async () => {
    const { db, dock } = await setup();
    try {
      await dock.seed([
        { side: "left", split: "vertical", panes: [{ type: "alpha" }, { type: "beta" }] },
      ]);
      const root = (await dock.get()).sides.find((entry) => entry.side === "left")?.root;
      expect(root?.type).toBe("split");
      expect(stacksOf(root).map((stack) => paneIdsIn(stack).length)).toEqual([1, 1]);
    } finally {
      await db.destroy();
    }
  });
});

describe("DockService nested seed", () => {
  const nested: DockConfig = [
    {
      side: "left",
      split: "vertical",
      panes: [
        { type: "alpha" },
        {
          split: "horizontal",
          panes: [{ type: "beta" }, { tabs: [{ type: "alpha" }, { type: "locked" }] }],
        },
      ],
    },
  ];

  test("nested groups seed a tree of splits and tab stacks", async () => {
    const { db, dock } = await setup();
    try {
      await dock.seed(nested);
      const root = (await dock.get()).sides.find((entry) => entry.side === "left")?.root;
      expect(root?.type).toBe("split");
      if (root?.type !== "split") return;
      expect(root.dir).toBe("vertical");
      const [first, second] = root.children;
      expect(first?.type).toBe("stack");
      // A split inside a split rides in a stack of its own as that stack's one layout tab.
      const group = second?.type === "stack" ? second.tabs[0] : undefined;
      expect(group && "layout" in group && group.layout.type === "split" && group.layout.dir).toBe(
        "horizontal",
      );
      expect(stacksOf(root).map((stack) => paneIdsIn(stack).length)).toEqual([1, 0, 1, 2]);
    } finally {
      await db.destroy();
    }
  });

  test("a split group inside a tabs group seeds a layout tab beside the pane tabs", async () => {
    const { db, dock } = await setup();
    try {
      await dock.seed([
        {
          side: "left",
          split: "vertical",
          panes: [
            {
              tabs: [
                { type: "alpha" },
                { split: "horizontal", panes: [{ type: "beta" }, { type: "locked" }] },
              ],
            },
          ],
        },
      ]);
      const root = (await dock.get()).sides.find((entry) => entry.side === "left")?.root;
      expect(root?.type).toBe("stack");
      if (root?.type !== "stack") return;
      const [pane, layoutTab] = root.tabs;
      expect(pane && "pane" in pane).toBe(true);
      expect(layoutTab && "layout" in layoutTab && layoutTab.layout.type).toBe("split");
      expect(root.active).toBe(pane && "pane" in pane ? pane.pane : "");
      expect(panesOf(root)).toHaveLength(3);
    } finally {
      await db.destroy();
    }
  });

  test("a split group that builds down to one pane is just that pane's tab", async () => {
    const { db, dock } = await setup();
    try {
      await dock.seed(
        [
          {
            side: "left",
            split: "vertical",
            panes: [
              {
                tabs: [
                  { type: "alpha" },
                  { split: "horizontal", panes: [{ type: "beta" }, { type: "ghost" }] },
                ],
              },
            ],
          },
        ],
        { onSkip: () => {} },
      );
      const root = (await dock.get()).sides.find((entry) => entry.side === "left")?.root;
      expect(root?.type === "stack" && root.tabs.every((tab) => "pane" in tab)).toBe(true);
    } finally {
      await db.destroy();
    }
  });

  test("unregistered types are skipped and an emptied group disappears", async () => {
    const { db, dock } = await setup();
    try {
      const skipped: string[] = [];
      await dock.seed(
        [
          {
            side: "left",
            split: "vertical",
            panes: [{ type: "alpha" }, { split: "horizontal", panes: [{ type: "ghost" }] }],
          },
        ],
        { onSkip: (type) => skipped.push(type) },
      );
      const root = (await dock.get()).sides.find((entry) => entry.side === "left")?.root;
      expect(skipped).toEqual(["ghost"]);
      expect(root?.type).toBe("stack");
    } finally {
      await db.destroy();
    }
  });
});
