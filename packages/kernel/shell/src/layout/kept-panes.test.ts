import { beforeEach, describe, expect, test } from "bun:test";
import { useKeptPanes } from "./kept-panes.ts";

const MINUTE = 60_000;
const everything = new Set(["a", "b", "c", "d", "dock", "main", "old", "active"]);

function kept(): string[] {
  return Object.keys(useKeptPanes.getState().shown).sort();
}

beforeEach(() => {
  useKeptPanes.setState({ shown: {}, visible: new Set() });
});

describe("kept panes", () => {
  test("a limit of 0 keeps only the pane a stack shows", () => {
    const store = useKeptPanes.getState();
    store.show("a", everything, 1, 0, 0);
    store.hide("a", 0, 0, 2);
    store.show("b", everything, 3, 0, 0);
    expect(kept()).toEqual(["b"]);
  });

  test("keeps the shown pane and the most recently shown others, up to the limit", () => {
    const store = useKeptPanes.getState();
    for (const [index, id] of ["a", "b", "c", "d"].entries()) {
      store.show(id, everything, index + 1, 2, 0);
      store.hide(id, 2, 0, index + 1);
    }
    // Hiding d kept d and c as the two most recent hidden panes, so b was dropped.
    store.show("d", everything, 10, 2, 0);
    expect(kept()).toEqual(["c", "d"]);
  });

  test("keeps every pane that some stack shows, even with a limit of 0", () => {
    const store = useKeptPanes.getState();
    store.show("dock", everything, 1, 0, 0);
    store.show("main", everything, 2, 0, 0);
    expect(kept()).toEqual(["dock", "main"]);
  });

  test("drops a pane shown longer ago than the timeout, but keeps a shown one", () => {
    const store = useKeptPanes.getState();
    store.show("old", everything, 0, 5, MINUTE);
    store.hide("old", 5, MINUTE, 0);
    store.show("active", everything, 10 * MINUTE, 5, MINUTE);
    expect(kept()).toEqual(["active"]);
  });

  test("a timeout of 0 never drops a pane by time", () => {
    const store = useKeptPanes.getState();
    store.show("old", everything, 0, 5, 0);
    store.hide("old", 5, 0, 0);
    store.show("active", everything, 100 * MINUTE, 5, 0);
    expect(kept()).toEqual(["active", "old"]);
  });

  test("expire drops the kept panes shown longer ago than the timeout", () => {
    const store = useKeptPanes.getState();
    store.show("a", everything, 0, 5, 10 * MINUTE);
    store.hide("a", 5, 10 * MINUTE, 0);
    store.show("b", everything, 5 * MINUTE, 5, 10 * MINUTE);
    store.hide("b", 5, 10 * MINUTE, 5 * MINUTE);
    store.expire(12 * MINUTE, 5, 10 * MINUTE);
    expect(kept()).toEqual(["b"]);
  });

  test("a pane that is no longer live is not kept", () => {
    const store = useKeptPanes.getState();
    store.show("a", new Set(["a"]), 1, 5, 0);
    store.hide("a", 5, 0, 2);
    store.show("b", new Set(["b"]), 3, 5, 0);
    expect(kept()).toEqual(["b"]);
  });
});
