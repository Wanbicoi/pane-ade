import { describe, expect, test } from "bun:test";
import { clampDockSize, DOCK_DEFAULT_SIZE, dockConfigSchema, readDockConfig } from "./dock.ts";

const parse = (raw: unknown) => dockConfigSchema.parse(raw ?? []);

describe("dockConfigSchema", () => {
  test("absent or null means an empty dock", () => {
    expect(parse(undefined)).toEqual([]);
    expect(parse(null)).toEqual([]);
  });

  test("keeps the listed order and normalizes string and object pane entries", () => {
    expect(
      parse([
        { side: "left", panes: ["explorer", { type: "terminal", config: { shell: "zsh" } }] },
        { side: "top", panes: [] },
      ]),
    ).toEqual([
      {
        side: "left",
        panes: [{ type: "explorer" }, { type: "terminal", config: { shell: "zsh" } }],
      },
      { side: "top", panes: [] },
    ]);
  });

  test("tolerates pane types that are not registered yet", () => {
    expect(parse([{ side: "bottom", panes: ["ghost"] }])).toEqual([
      { side: "bottom", panes: [{ type: "ghost" }] },
    ]);
  });

  test("defaults a side without panes to an empty list", () => {
    expect(parse([{ side: "right" }])).toEqual([{ side: "right", panes: [] }]);
  });

  test("keeps a pane config object untouched", () => {
    const config = { nested: { deep: true }, list: [1, 2] };
    expect(parse([{ side: "left", panes: [{ type: "pane", config }] }])).toEqual([
      { side: "left", panes: [{ type: "pane", config }] },
    ]);
  });

  test("rejects malformed input", () => {
    const cases: unknown[] = [
      "no",
      [3],
      [{ side: "middle", panes: [] }],
      [{ side: "left", panes: "x" }],
      [{ side: "left", panes: [""] }],
      [{ side: "left", panes: [], extra: 1 }],
      [{ side: "left", panes: [{ type: "pane", extra: 1 }] }],
    ];
    for (const raw of cases) {
      expect(dockConfigSchema.safeParse(raw).success).toBe(false);
    }
  });

  test("rejects a side listed twice", () => {
    expect(
      dockConfigSchema.safeParse([
        { side: "left", panes: [] },
        { side: "left", panes: [] },
      ]).success,
    ).toBe(false);
  });
});

describe("readDockConfig", () => {
  test("reads layout.dock from the config sections and defaults to empty", () => {
    const dock = [{ side: "top" as const, panes: [{ type: "demo" }] }];
    expect(readDockConfig({ layout: { dock } })).toEqual(dock);
    expect(readDockConfig(undefined)).toEqual([]);
    expect(readDockConfig({ layout: {} })).toEqual([]);
  });
});

describe("dock side size and collapse", () => {
  test("clampDockSize keeps a size within bounds and rounds it", () => {
    expect(clampDockSize(5)).toBe(80);
    expect(clampDockSize(5000)).toBe(1200);
    expect(clampDockSize(300.4)).toBe(300);
    expect(clampDockSize(Number.NaN)).toBe(DOCK_DEFAULT_SIZE);
  });
});

describe("dock seed groups", () => {
  const parse = (side: unknown) => dockConfigSchema.safeParse([side]);

  test("a split side accepts nested split and tabs groups", () => {
    const result = parse({
      side: "left",
      split: "vertical",
      panes: [
        "workspaces",
        { split: "horizontal", panes: ["agents", { tabs: ["tasks", { type: "explorer" }] }] },
      ],
    });
    expect(result.success).toBe(true);
  });

  test("a tabs group accepts a split group as one tab, nested to any depth", () => {
    const result = parse({
      side: "left",
      split: "vertical",
      panes: [
        {
          tabs: [
            "terminal",
            {
              split: "horizontal",
              panes: ["workspaces", { tabs: ["tasks", { split: "vertical", panes: ["a", "b"] }] }],
            },
          ],
        },
      ],
    });
    expect(result.success).toBe(true);
  });

  test("a side without split rejects a group among its tabs", () => {
    const result = parse({ side: "left", panes: ["a", { tabs: ["b"] }] });
    expect(result.success).toBe(false);
  });

  test("a group needs a split direction, and tabs hold only panes", () => {
    expect(parse({ side: "left", split: "vertical", panes: [{ panes: ["a"] }] }).success).toBe(
      false,
    );
    expect(
      parse({ side: "left", split: "vertical", panes: [{ tabs: [{ tabs: ["a"] }] }] }).success,
    ).toBe(false);
  });

  test("nesting deeper than the limit is rejected", () => {
    let node: unknown = "a";
    for (let i = 0; i < 13; i++) node = { split: "vertical", panes: [node, "b"] };
    expect(parse({ side: "left", split: "horizontal", panes: [node] }).success).toBe(false);
  });
});

describe("dock seed depth boundary", () => {
  test("nesting exactly at the limit is accepted", () => {
    let node: unknown = { split: "vertical", panes: ["a", "b"] };
    for (let i = 0; i < 10; i++) node = { split: "vertical", panes: [node, "b"] };
    const result = dockConfigSchema.safeParse([
      { side: "left", split: "horizontal", panes: [node] },
    ]);
    expect(result.success).toBe(true);
  });
});
