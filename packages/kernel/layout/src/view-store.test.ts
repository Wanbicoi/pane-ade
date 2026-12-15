import { describe, expect, test } from "bun:test";
import { type PaneViewEntry, ViewStore } from "./view-store.ts";

describe("ViewStore", () => {
  test("notifies on a change and lists every pane's state", () => {
    const store = new ViewStore();
    const seen: PaneViewEntry[] = [];
    store.onChange((entry) => seen.push(entry));
    store.set({ paneId: "a", view: { line: 1 } });
    store.set({ paneId: "b", view: { line: 9 } });
    expect(seen.map((entry) => entry.paneId)).toEqual(["a", "b"]);
    expect(store.all()).toHaveLength(2);
  });

  test("drops a write that changes nothing", () => {
    const store = new ViewStore();
    let count = 0;
    store.onChange(() => {
      count += 1;
    });
    store.set({ paneId: "a", view: { line: 1, col: 2 } });
    store.set({ paneId: "a", view: { line: 1, col: 2 } });
    expect(count).toBe(1);
    store.set({ paneId: "a", view: { line: 1, col: 2 }, restoredAt: 5 });
    expect(count).toBe(2);
  });

  test("forgets a closed pane and stops notifying an unsubscribed handler", () => {
    const store = new ViewStore();
    let count = 0;
    const off = store.onChange(() => {
      count += 1;
    });
    store.set({ paneId: "a", view: 1 });
    store.forgetPane("a");
    expect(store.all()).toEqual([]);
    off();
    store.set({ paneId: "a", view: 2 });
    expect(count).toBe(1);
  });
});
