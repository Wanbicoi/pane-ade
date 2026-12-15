import { describe, expect, test } from "bun:test";
import { layoutNodeSchema } from "./schema.ts";

describe("layoutNodeSchema", () => {
  test("accepts a split whose leaves are stacks", () => {
    const tree = {
      type: "split",
      dir: "horizontal",
      children: [
        { type: "stack", tabs: [{ pane: "a" }, { pane: "b" }], active: "b" },
        { type: "stack", tabs: [{ pane: "c" }], active: "c" },
      ],
    };
    expect(layoutNodeSchema.safeParse(tree).success).toBe(true);
  });

  test("rejects a bare pane leaf", () => {
    expect(layoutNodeSchema.safeParse({ type: "pane", paneId: "a" }).success).toBe(false);
  });

  test("rejects a stack whose active pane is not one of its panes", () => {
    const stray = { type: "stack", tabs: [{ pane: "a" }, { pane: "b" }], active: "z" };
    expect(layoutNodeSchema.safeParse(stray).success).toBe(false);
  });

  test("accepts an optional header position and rejects an unknown one", () => {
    const base = { type: "stack", tabs: [{ pane: "a" }], active: "a" };
    for (const header of ["top", "bottom", "left", "right"]) {
      expect(layoutNodeSchema.safeParse({ ...base, header }).success).toBe(true);
    }
    expect(layoutNodeSchema.safeParse({ ...base, header: "middle" }).success).toBe(false);
  });

  test("rejects a stack without an active pane", () => {
    expect(layoutNodeSchema.safeParse({ type: "stack", tabs: [{ pane: "a" }] }).success).toBe(
      false,
    );
  });
});
