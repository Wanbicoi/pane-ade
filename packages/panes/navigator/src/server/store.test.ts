import { describe, expect, test } from "bun:test";
import type { Stop } from "../shared/index.ts";
import { createNavigatorStore } from "./store.ts";

function memory() {
  const data = new Map<string, unknown>();
  return {
    data,
    get: async (key: string): Promise<unknown> => data.get(key),
    set: async (key: string, value: unknown): Promise<void> => void data.set(key, value),
    delete: async (key: string): Promise<void> => void data.delete(key),
    list: async (prefix = ""): Promise<string[]> =>
      [...data.keys()].filter((key) => key.startsWith(prefix)),
  };
}

function stop(id: string, parentId: string | null = null): Stop {
  return {
    id,
    parentId,
    at: 1,
    visitedChild: null,
    anchor: null,
    place: {
      paneType: "editor",
      paneId: "p1",
      workspaceId: "w1",
      config: { path: `/w/${id}.ts` },
      view: { path: `/w/${id}.ts`, line: 3, col: 1 },
      label: `${id}.ts:3`,
    },
  };
}

describe("navigator store", () => {
  test("writes only the stops that changed and reads them all back", async () => {
    const storage = memory();
    const store = createNavigatorStore(storage);

    await store.save({ upsert: [stop("a"), stop("b", "a")], remove: [], current: "b" });
    await store.save({ upsert: [stop("c", "b")], remove: [], current: "c" });

    const loaded = await store.load();
    expect(loaded.stops.map((entry) => entry.id).sort()).toEqual(["a", "b", "c"]);
    expect(loaded.current).toBe("c");
  });

  test("removes dropped stops and forgets a current that is gone", async () => {
    const storage = memory();
    const store = createNavigatorStore(storage);
    await store.save({ upsert: [stop("a"), stop("b", "a")], remove: [], current: "b" });

    await store.save({ upsert: [], remove: ["b"], current: "b" });

    const loaded = await store.load();
    expect(loaded.stops.map((entry) => entry.id)).toEqual(["a"]);
    expect(loaded.current).toBeNull();
  });

  test("skips a stored stop that no longer parses", async () => {
    const storage = memory();
    const store = createNavigatorStore(storage);
    await store.save({ upsert: [stop("a")], remove: [], current: "a" });
    storage.data.set("stop/old", { id: "old", shape: "from an older pane" });

    const loaded = await store.load();

    expect(loaded.stops.map((entry) => entry.id)).toEqual(["a"]);
    expect(loaded.current).toBe("a");
  });
});
