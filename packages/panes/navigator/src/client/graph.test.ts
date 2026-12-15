import { describe, expect, test } from "bun:test";
import type { Place, Stop } from "../shared/index.ts";
import { layoutGraph } from "./graph.ts";
import { trailOf } from "./trail.ts";

const PLACE: Place = {
  paneType: "editor",
  paneId: "p1",
  workspaceId: "w1",
  config: {},
  view: null,
  label: "x",
};

function stop(id: string, parentId: string | null, at: number): Stop {
  return { id, parentId, at, visitedChild: null, anchor: null, place: { ...PLACE, label: id } };
}

function labels(graph: ReturnType<typeof layoutGraph>): string[] {
  return graph.rows.map((entry) => `${entry.stop.id}@${entry.lane}`);
}

describe("layoutGraph", () => {
  test("a history thousands of steps deep lays out without overflowing the stack", () => {
    const stops = Array.from({ length: 20000 }, (_, i) =>
      stop(`s${i}`, i === 0 ? null : `s${i - 1}`, i + 1),
    );
    const graph = layoutGraph(trailOf(stops, "s19999"));

    expect(graph.rows).toHaveLength(20000);
    expect(graph.lanes).toBe(1);
  });

  test("a straight history is one lane, newest first", () => {
    const graph = layoutGraph(
      trailOf([stop("a", null, 1), stop("b", "a", 2), stop("c", "b", 3)], "c"),
    );

    expect(labels(graph)).toEqual(["c@0", "b@0", "a@0"]);
    expect(graph.lanes).toBe(1);
    expect(graph.edges.map((edge) => [edge.from.row, edge.to.row])).toEqual([
      [0, 1],
      [1, 2],
    ]);
  });

  test("the first child keeps the lane and each further child opens one to the right", () => {
    const graph = layoutGraph(
      trailOf([stop("a", null, 1), stop("b", "a", 2), stop("d", "b", 3), stop("c", "a", 4)], "c"),
    );

    expect(labels(graph)).toEqual(["c@1", "d@0", "b@0", "a@0"]);
    expect(graph.lanes).toBe(2);
    const forkEdge = graph.edges.find((edge) => edge.childId === "c");
    expect(forkEdge?.from).toEqual({ row: 0, lane: 1 });
    expect(forkEdge?.to).toEqual({ row: 3, lane: 0 });
  });

  test("stops with equal times still place a parent before its child", () => {
    const graph = layoutGraph(trailOf([stop("b", "a", 5), stop("a", null, 5)], "b"));

    expect(labels(graph)).toEqual(["b@0", "a@0"]);
  });

  test("a history with nothing in it has no rows", () => {
    expect(layoutGraph(trailOf([], null))).toEqual({ rows: [], edges: [], lanes: 0 });
  });
});
