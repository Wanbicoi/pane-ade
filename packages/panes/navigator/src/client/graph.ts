import type { Stop } from "../shared/index.ts";
import type { Trail } from "./trail.ts";

export interface GraphRow {
  stop: Stop;
  row: number;
  lane: number;
}

export interface GraphEdge {
  childId: string;
  from: { row: number; lane: number };
  to: { row: number; lane: number };
}

export interface Graph {
  rows: GraphRow[];
  edges: GraphEdge[];
  lanes: number;
}

const oldestFirst = (a: Stop, b: Stop): number => a.at - b.at || a.id.localeCompare(b.id);

interface Lanes {
  lane: ReadonlyMap<string, number>;
  /** NOTE: How many steps below its root each stop is, to put a parent above its child when times are equal. */
  depth: ReadonlyMap<string, number>;
  count: number;
}

// @unit navigator.graph-lanes Give every branch a lane, parents before children
// The first child of a stop continues its lane, so a branch stays in one column; each further
// child opens a new lane to the right.
function assignLanes(trail: Trail): Lanes {
  const byParent = new Map<string | null, Stop[]>();
  for (const stop of Object.values(trail.stops)) {
    const parentId = stop.parentId !== null && trail.stops[stop.parentId] ? stop.parentId : null;
    byParent.set(parentId, [...(byParent.get(parentId) ?? []), stop]);
  }
  const lane = new Map<string, number>();
  const depth = new Map<string, number>();
  let count = 0;
  // An explicit stack, not recursion: a history is often one straight line thousands of steps
  // deep, which would overflow the call stack. Children are pushed in reverse so the oldest is
  // placed first, which keeps lane numbers in the order a recursive walk would give them.
  const pending: { stop: Stop; at: number; level: number; opensLane: boolean }[] = [];
  const open = (stop: Stop, at: number, level: number): void => {
    lane.set(stop.id, at);
    depth.set(stop.id, level);
    const children = (byParent.get(stop.id) ?? []).sort(oldestFirst);
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      if (child) pending.push({ stop: child, at, level: level + 1, opensLane: index > 0 });
    }
  };
  for (const root of (byParent.get(null) ?? []).sort(oldestFirst)) {
    count += 1;
    open(root, count - 1, 0);
    for (let next = pending.pop(); next; next = pending.pop()) {
      if (next.opensLane) count += 1;
      open(next.stop, next.opensLane ? count - 1 : next.at, next.level);
    }
  }
  return { lane, depth, count };
}

function edgesOf(rows: readonly GraphRow[]): GraphEdge[] {
  const rowOf = new Map(rows.map((entry) => [entry.stop.id, entry]));
  return rows.flatMap((entry): GraphEdge[] => {
    const parent = entry.stop.parentId === null ? undefined : rowOf.get(entry.stop.parentId);
    if (!parent) return [];
    return [
      {
        childId: entry.stop.id,
        from: { row: entry.row, lane: entry.lane },
        to: { row: parent.row, lane: parent.lane },
      },
    ];
  });
}

// @unit navigator.graph-layout Place every stop in a row and a lane, like a git log graph
// Rows run newest first, so the newest stop is at the top. Parents are always placed before
// their children, so a lane never depends on an order of equal times.
export function layoutGraph(trail: Trail): Graph {
  // @call navigator.graph-lanes Give every branch a lane
  const { lane, depth, count } = assignLanes(trail);
  const ordered = Object.values(trail.stops).sort(
    (a, b) => b.at - a.at || (depth.get(b.id) ?? 0) - (depth.get(a.id) ?? 0),
  );
  const rows = ordered.map((stop, row) => ({ stop, row, lane: lane.get(stop.id) ?? 0 }));
  return { rows, edges: edgesOf(rows), lanes: count };
}
