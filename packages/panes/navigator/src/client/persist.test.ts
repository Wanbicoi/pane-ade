import { describe, expect, test } from "bun:test";
import { MAX_REMOVES_LIMIT, MAX_STOPS_LIMIT, type Stop } from "../shared/index.ts";
import { createHistorySaver } from "./persist.ts";

function stop(id: string): Stop {
  return {
    id,
    parentId: null,
    at: 1,
    visitedChild: null,
    anchor: null,
    place: { paneType: "editor", paneId: "p", workspaceId: "w", config: {}, view: null, label: id },
  };
}

describe("createHistorySaver", () => {
  test("a batch over the server limit is split so every call fits", () => {
    const calls: { upsert: Stop[]; remove: string[] }[] = [];
    const saver = createHistorySaver((change) => void calls.push(change));
    const remove = Array.from({ length: MAX_REMOVES_LIMIT * 1.5 }, (_, i) => `r${i}`);

    saver.queue({ upsert: [stop("a")], remove }, "a");
    saver.flush();

    expect(calls.length).toBe(2);
    for (const call of calls) {
      expect(call.upsert.length).toBeLessThanOrEqual(MAX_STOPS_LIMIT);
      expect(call.remove.length).toBeLessThanOrEqual(MAX_REMOVES_LIMIT);
    }
    expect(calls.flatMap((call) => call.remove)).toEqual(remove);
  });

  test("a small batch is one call", () => {
    const calls: unknown[] = [];
    const saver = createHistorySaver((change) => void calls.push(change));
    saver.queue({ upsert: [stop("a")], remove: ["b"] }, "a");
    saver.flush();
    expect(calls.length).toBe(1);
  });
});
