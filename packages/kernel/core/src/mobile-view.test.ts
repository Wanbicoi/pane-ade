import { describe, expect, test } from "bun:test";
import { backIn, forwardIn, type MobileView, pruneIn, showIn, shownPaneId } from "./mobile-view.ts";

const EMPTY: MobileView = { history: [], index: -1 };

function visit(...ids: string[]): MobileView {
  return ids.reduce(showIn, EMPTY);
}

describe("a mobile view's history", () => {
  test("shows the pane last shown and nothing before any", () => {
    expect(shownPaneId(EMPTY)).toBeNull();
    expect(shownPaneId(visit("a", "b"))).toBe("b");
  });

  test("showing the shown pane again changes nothing", () => {
    const instance = visit("a");
    expect(showIn(instance, "a")).toBe(instance);
  });

  test("back and forward walk the stops and stop at the ends", () => {
    const instance = visit("a", "b", "c");
    const back = backIn(instance);
    expect(shownPaneId(back)).toBe("b");
    expect(shownPaneId(backIn(backIn(back)))).toBe("a");
    expect(shownPaneId(forwardIn(back))).toBe("c");
    expect(forwardIn(instance)).toBe(instance);
  });

  test("going back and then somewhere new drops the forward stops", () => {
    const forked = showIn(backIn(visit("a", "b", "c")), "d");
    expect(forked.history).toEqual(["a", "b", "d"]);
    expect(forwardIn(forked)).toBe(forked);
  });

  test("pruning keeps the shown pane when it survives", () => {
    const instance = backIn(visit("a", "b", "c"));
    const pruned = pruneIn(instance, (id) => id !== "a");
    expect(pruned.history).toEqual(["b", "c"]);
    expect(shownPaneId(pruned)).toBe("b");
  });

  test("pruning the shown pane lands on the nearest earlier survivor, else the first left", () => {
    const instance = backIn(visit("a", "b", "c"));
    expect(shownPaneId(pruneIn(instance, (id) => id !== "b"))).toBe("a");
    expect(shownPaneId(pruneIn(instance, (id) => id === "c"))).toBe("c");
    expect(pruneIn(instance, () => false)).toEqual({ history: [], index: -1 });
  });

  test("pruning nothing returns the same instance", () => {
    const instance = visit("a");
    expect(pruneIn(instance, () => true)).toBe(instance);
  });
});
