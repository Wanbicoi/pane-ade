import { describe, expect, test } from "bun:test";
import { kernelPushes } from "./push.ts";
import { MAX_VIEW_BYTES, paneViewStateSchema } from "./view.ts";

describe("pane view state", () => {
  test("accepts any small JSON value and an optional restore time", () => {
    expect(paneViewStateSchema.parse({ paneId: "p1", view: { line: 3, col: 1 } })).toEqual({
      paneId: "p1",
      view: { line: 3, col: 1 },
    });
    expect(paneViewStateSchema.parse({ paneId: "p1", view: null, restoredAt: 5 }).restoredAt).toBe(
      5,
    );
  });

  test("rejects a state past the size cap and a bad restore time", () => {
    const big = { text: "x".repeat(MAX_VIEW_BYTES) };
    expect(paneViewStateSchema.safeParse({ paneId: "p1", view: big }).success).toBe(false);
    expect(paneViewStateSchema.safeParse({ paneId: "p1", view: 1, restoredAt: -1 }).success).toBe(
      false,
    );
  });

  test("is pushed on its own topic with no revision", () => {
    expect("state.view" in kernelPushes).toBe(true);
    expect(kernelPushes["state.view"].safeParse({ paneId: "p1", view: 1 }).success).toBe(true);
  });
});
