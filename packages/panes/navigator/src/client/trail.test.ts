import { describe, expect, test } from "bun:test";
import { MAX_STOPS, type Place, type Stop } from "../shared/index.ts";
import {
  backTarget,
  emptyTrail,
  FOLD_LINES,
  foldPlace,
  forwardTarget,
  goTo,
  openStopBehind,
  record,
  replacePlace,
  type Trail,
  trailOf,
  trim,
} from "./trail.ts";

let counter = 0;
const newId = (): string => `s${++counter}`;

function editor(path: string, line: number, paneId = "p1"): Place {
  return {
    paneType: "editor",
    paneId,
    workspaceId: "w1",
    config: { path },
    view: { path, line, col: 1 },
    label: `${path}:${line}`,
  };
}

function walk(steps: readonly [Place, number][]): Trail {
  let trail = emptyTrail();
  for (const [place, now] of steps) trail = record(trail, place, { now, newId }).trail;
  return trail;
}

function at(trail: Trail): string | undefined {
  return trail.current === null ? undefined : trail.stops[trail.current]?.place.label;
}

const SECOND = 1000;

describe("record", () => {
  test("the first place is the root", () => {
    const { trail, upsert } = record(emptyTrail(), editor("/a", 1), { now: 0, newId });

    expect(upsert).toHaveLength(1);
    expect(trail.stops[trail.current ?? ""]?.parentId).toBeNull();
  });

  test("the same place adds nothing", () => {
    const first = record(emptyTrail(), editor("/a", 1), { now: 0, newId }).trail;

    const again = record(first, editor("/a", 1), { now: 5 * SECOND, newId });

    expect(again.upsert).toEqual([]);
    expect(again.trail).toBe(first);
  });

  test("each place is its own stop, however soon after the last one", () => {
    const trail = walk([
      [editor("/a", 10), 0],
      [editor("/a", 20), 0.01 * SECOND],
      [editor("/a", 21), 0.02 * SECOND],
    ]);

    expect(Object.keys(trail.stops)).toHaveLength(3);
    expect(at(trail)).toBe("/a:21");
  });

  test("another file or another pane is a new stop even within a second", () => {
    const trail = walk([
      [editor("/a", 1), 0],
      [editor("/b", 1), 100],
      [editor("/b", 1, "p2"), 200],
    ]);

    expect(Object.keys(trail.stops)).toHaveLength(3);
  });
});

describe("branches", () => {
  function forked() {
    const base = walk([
      [editor("/a", 1), 0],
      [editor("/b", 1), 5 * SECOND],
      [editor("/c", 1), 10 * SECOND],
    ]);
    const b = Object.values(base.stops).find((stop) => stop.place.label === "/b:1");
    const back = goTo(base, b?.id ?? "")?.trail ?? base;
    const trail = record(back, editor("/d", 1), { now: 15 * SECOND, newId }).trail;
    return { trail, b: b?.id ?? "" };
  }

  test("going somewhere new after going back keeps both branches", () => {
    const { trail, b } = forked();

    const children = Object.values(trail.stops).filter((stop) => stop.parentId === b);
    expect(children.map((stop) => stop.place.label).sort()).toEqual(["/c:1", "/d:1"]);
    expect(at(trail)).toBe("/d:1");
  });

  test("Back goes to the parent and Forward returns to the branch that was left", () => {
    const { trail } = forked();

    const parent = backTarget(trail);
    const back = goTo(trail, parent ?? "")?.trail ?? trail;

    expect(at(back)).toBe("/b:1");
    expect(back.stops[forwardTarget(back) ?? ""]?.place.label).toBe("/d:1");
  });

  test("clicking a stop on the other branch makes Forward follow that branch", () => {
    const { trail, b } = forked();
    const c = Object.values(trail.stops).find((stop) => stop.place.label === "/c:1");

    const onC = goTo(trail, c?.id ?? "")?.trail ?? trail;
    const backToB = goTo(onC, b)?.trail ?? onC;

    expect(backToB.stops[forwardTarget(backToB) ?? ""]?.place.label).toBe("/c:1");
  });

  test("a stop never walked through offers its newest child", () => {
    const { trail, b } = forked();
    const stop = trail.stops[b];
    if (!stop) throw new Error("the fork has no parent stop");
    const unvisited = { ...trail, stops: { ...trail.stops, [b]: { ...stop, visitedChild: null } } };

    const target = forwardTarget({ ...unvisited, current: b });

    expect(unvisited.stops[target ?? ""]?.place.label).toBe("/d:1");
  });

  test("there is nothing before the root and nothing after a leaf", () => {
    const trail = walk([[editor("/a", 1), 0]]);

    expect(backTarget(trail)).toBeNull();
    expect(forwardTarget(trail)).toBeNull();
    expect(backTarget(emptyTrail())).toBeNull();
    expect(goTo(trail, "missing")).toBeNull();
  });
});

describe("the cap", () => {
  test("a straight history drops its oldest stops and the next one becomes the root", () => {
    let trail = emptyTrail();
    const removed = new Set<string>();
    for (let index = 0; index < MAX_STOPS + 5; index += 1) {
      const change = record(trail, editor(`/f${index}`, 1), { now: index * 10 * SECOND, newId });
      trail = change.trail;
      for (const id of change.remove) removed.add(id);
    }

    expect(Object.keys(trail.stops)).toHaveLength(MAX_STOPS);
    expect(removed.size).toBe(5);
    const roots = Object.values(trail.stops).filter((stop) => stop.parentId === null);
    expect(roots).toHaveLength(1);
    expect(at(trail)).toBe(`/f${MAX_STOPS + 4}:1`);
  });

  test("a dead branch goes before anything on the way to the current stop", () => {
    let trail = walk([
      [editor("/a", 1), 0],
      [editor("/b", 1), 10 * SECOND],
    ]);
    const a = Object.values(trail.stops).find((stop) => stop.parentId === null)?.id ?? "";
    trail = goTo(trail, a)?.trail ?? trail;
    trail = record(trail, editor("/c", 1), { now: 20 * SECOND, newId }).trail;
    const dead = Object.values(trail.stops).find((stop) => stop.place.label === "/b:1")?.id ?? "";

    let removed: string[] = [];
    for (let index = 0; index < MAX_STOPS; index += 1) {
      const change = record(trail, editor(`/g${index}`, 1), {
        now: (30 + index * 10) * SECOND,
        newId,
      });
      trail = change.trail;
      removed = [...removed, ...change.remove];
    }

    expect(removed[0]).toBe(dead);
    expect(Object.keys(trail.stops)).toHaveLength(MAX_STOPS);
    expect(trail.stops[trail.current ?? ""]).toBeDefined();
  });
});

describe("a configured limit", () => {
  test("a stored history thousands of stops over the limit trims in one quick pass", () => {
    const stops = Array.from({ length: 6500 }, (_, index) => ({
      id: `t${index}`,
      parentId: index === 0 ? null : `t${index - 1}`,
      at: index + 1,
      visitedChild: null,
      anchor: null,
      place: editor(`/f${index}`, 1),
    }));
    const start = performance.now();

    const change = trim(trailOf(stops, "t6499"), 500);

    expect(performance.now() - start).toBeLessThan(2000);
    expect(Object.keys(change.trail.stops)).toHaveLength(500);
    expect(change.trail.current).toBe("t6499");
    expect(change.remove).toHaveLength(6000);
  });

  test("record prunes to the limit it is given", () => {
    let trail = emptyTrail();
    for (let index = 0; index < 5; index += 1) {
      trail = record(trail, editor(`/f${index}`, 1), {
        now: index * 10 * SECOND,
        newId,
        maxStops: 3,
      }).trail;
    }

    expect(Object.keys(trail.stops)).toHaveLength(3);
    expect(at(trail)).toBe("/f4:1");
  });

  test("trim cuts a stored trail and reports what it dropped", () => {
    const trail = walk([
      [editor("/a", 1), 0],
      [editor("/b", 1), 10 * SECOND],
      [editor("/c", 1), 20 * SECOND],
    ]);

    const change = trim(trail, 2);

    expect(Object.keys(change.trail.stops)).toHaveLength(2);
    expect(change.remove).toHaveLength(1);
    expect(change.trail.stops[change.trail.current ?? ""]?.place.label).toBe("/c:1");
  });
});

describe("foldPlace", () => {
  const withView = (place: Place, view: Place["view"]): Place => ({ ...place, view });
  const stopAt = (place: Place, anchor: number | null): Stop => ({
    id: "s",
    parentId: null,
    place,
    at: 0,
    visitedChild: null,
    anchor,
  });
  const folds = (stop: Stop, place: Place): boolean =>
    foldPlace(emptyTrail(), stop, place) !== null;

  test("a move of up to FOLD_LINES lines from the anchor folds, further does not", () => {
    const stop = stopAt(editor("/a", 10), 10);

    expect(folds(stop, editor("/a", 10 + FOLD_LINES))).toBe(true);
    expect(folds(stop, editor("/a", 10 - FOLD_LINES))).toBe(true);
    expect(folds(stop, editor("/a", 10 + FOLD_LINES + 1))).toBe(false);
  });

  test("a long walk in small steps breaks off once it is FOLD_LINES from the anchor", () => {
    let stop = stopAt(editor("/a", 1), 1);
    const steps: number[] = [];
    for (let line = 2; line <= 30; line += 1) {
      const change = foldPlace(emptyTrail(), stop, editor("/a", line));
      if (!change) {
        steps.push(line);
        break;
      }
      stop = change.upsert[0] ?? stop;
    }

    expect(steps).toEqual([1 + FOLD_LINES + 1]);
    expect(stop.anchor).toBe(1);
    expect(stop.place.label).toBe(`/a:${FOLD_LINES + 1}`);
  });

  test("a column change on the same line folds; the same place does not", () => {
    const stop = stopAt(editor("/a", 4), 4);

    expect(folds(stop, withView(editor("/a", 4), { path: "/a", line: 4, col: 7 }))).toBe(true);
    expect(folds(stop, editor("/a", 4))).toBe(false);
  });

  test("a stop with no anchor takes the first position in its pane as its anchor", () => {
    const seeded = stopAt(withView(editor("/a", 1), null), null);

    const change = foldPlace(emptyTrail(), seeded, editor("/a", 25));

    expect(change?.upsert[0]?.anchor).toBe(25);
  });

  test("another file, another pane or a view without a line never folds", () => {
    const stop = stopAt(editor("/a", 4), 4);

    expect(folds(stop, editor("/b", 4))).toBe(false);
    expect(folds(stop, editor("/a", 4, "p2"))).toBe(false);
    expect(folds(stop, withView(editor("/a", 4), { focus: "row" }))).toBe(false);
  });
});

describe("replacePlace", () => {
  test("puts a new place on a stop and reports it", () => {
    const trail = walk([[editor("/a", 1), 0]]);
    const id = trail.current ?? "";

    const change = replacePlace(trail, id, editor("/a", 1, "p9"));

    expect(change.trail.stops[id]?.place.paneId).toBe("p9");
    expect(change.upsert).toHaveLength(1);
    expect(replacePlace(trail, "missing", editor("/a", 1)).upsert).toEqual([]);
  });
});

describe("openStopBehind", () => {
  const threePanes = (): Trail =>
    walk([
      [editor("/a", 1, "p1"), 0],
      [editor("/b", 1, "p2"), SECOND],
      [editor("/c", 1, "p3"), 2 * SECOND],
    ]);
  const open =
    (...ids: string[]) =>
    (paneId: string) =>
      ids.includes(paneId);

  test("is the current stop when its pane is open", () => {
    const trail = threePanes();

    expect(openStopBehind(trail, open("p3"))).toBe(trail.current);
  });

  test("walks up past the stops whose panes are closed", () => {
    const trail = threePanes();

    const found = openStopBehind(trail, open("p1"));

    expect(trail.stops[found ?? ""]?.place.paneId).toBe("p1");
  });

  test("is null when no stop on the way has an open pane", () => {
    expect(openStopBehind(threePanes(), open())).toBeNull();
    expect(openStopBehind(emptyTrail(), open("p1"))).toBeNull();
  });
});
