import { describe, expect, test } from "bun:test";
import { barConfigSchema, DEFAULT_BAR } from "./bar.ts";

const parse = (raw: unknown) => barConfigSchema.safeParse(raw);

describe("bar config", () => {
  test("accepts command and menu entries and fills menu defaults", () => {
    const result = parse({
      left: [{ command: "search.workspaces" }, { command: "search.open", icon: "search" }],
      right: [{ menu: [{ command: "pane.newTerminal", label: "terminal" }] }],
    });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.center).toBeUndefined();
    expect(result.data.right?.[0]).toMatchObject({
      menu: [{ command: "pane.newTerminal", separatorBefore: false }],
    });
  });

  test("keeps the args of a button", () => {
    const result = parse({ left: [{ command: "pane.newTerminal", args: { argv: ["claude"] } }] });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.left?.[0]).toMatchObject({ args: { argv: ["claude"] } });
  });

  test("keeps the args of a menu item and leaves another item without", () => {
    const result = parse({
      right: [
        {
          menu: [
            { command: "pane.newTerminal", label: "claude", args: { argv: ["claude"] } },
            { command: "pane.newTerminal", label: "terminal" },
          ],
        },
      ],
    });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.right?.[0]).toMatchObject({
      menu: [{ args: { argv: ["claude"] } }, { label: "terminal" }],
    });
  });

  test("rejects args that are not a record", () => {
    expect(parse({ left: [{ command: "x", args: ["claude"] }] }).success).toBe(false);
  });

  test("rejects an entry of an unknown shape or with an unknown key", () => {
    expect(parse({ left: [{ entry: "brand" }] }).success).toBe(false);
    expect(parse({ left: [{ command: "search.open", color: "red" }] }).success).toBe(false);
    expect(parse({ left: ["brand"] }).success).toBe(false);
    expect(parse({ left: [{ pane: "brand" }] }).success).toBe(false);
  });

  test("rejects an empty menu and an over-long region", () => {
    expect(parse({ left: [{ menu: [] }] }).success).toBe(false);
    const many = Array.from({ length: 33 }, () => ({ command: "search.open" }));
    expect(parse({ left: many }).success).toBe(false);
  });

  test("accepts a widget entry by name", () => {
    expect(parse({ center: [{ widget: "notes.clock" }] })).toMatchObject({
      success: true,
      data: { center: [{ widget: "notes.clock" }] },
    });
    expect(parse({ center: [{ widget: "" }] }).success).toBe(false);
  });

  test("a bar with no config is the default bar", () => {
    expect(parse({})).toMatchObject({ success: true, data: DEFAULT_BAR });
    expect(DEFAULT_BAR).toEqual({});
  });

  test("a region left out is left to the default entries", () => {
    expect(parse({ left: [] })).toMatchObject({ success: true, data: { left: [] } });
  });

  test("three empty regions seed an empty bar", () => {
    expect(parse({ left: [], center: [], right: [] })).toMatchObject({
      success: true,
      data: { left: [], center: [], right: [] },
    });
  });

  test("the mobile bar has the same three regions, each left out or emptied on its own", () => {
    const mobile = {
      left: [{ command: "mobile.back" }],
      center: [{ widget: "agents.dots" }],
      right: [],
    };
    expect(parse({ mobile })).toMatchObject({ success: true, data: { mobile } });
    expect(parse({ mobile: {} })).toMatchObject({ success: true, data: { mobile: {} } });
    expect(parse({}).success && parse({}).data).not.toHaveProperty("mobile");
    expect(parse({ mobile: [{ command: "mobile.back" }] }).success).toBe(false);
    expect(parse({ mobile: { mobile: [] } }).success).toBe(false);
    expect(parse({ mobile: { left: [{ entry: "brand" }] } }).success).toBe(false);
  });

  test("a resolved config validates again unchanged", () => {
    const once = parse({ left: [{ command: "search.open" }] });
    expect(once.success).toBe(true);
    if (!once.success) return;
    expect(parse(once.data)).toMatchObject({ success: true, data: once.data });
  });
});
