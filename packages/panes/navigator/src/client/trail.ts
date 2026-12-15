import { MAX_STOPS, type Place, type Stop } from "../shared/index.ts";

/** The history tree: every stop by id and the one the user is at. Never mutated; each step returns the next. */
export interface Trail {
  stops: Readonly<Record<string, Stop>>;
  current: string | null;
}

export interface TrailChange {
  trail: Trail;
  upsert: Stop[];
  remove: string[];
}

const NOTHING = (trail: Trail): TrailChange => ({ trail, upsert: [], remove: [] });

export function emptyTrail(): Trail {
  return { stops: {}, current: null };
}

export function trailOf(stops: readonly Stop[], current: string | null): Trail {
  return { stops: Object.fromEntries(stops.map((stop) => [stop.id, stop])), current };
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Whether two places are the same spot; the label is only how it is shown. */
function samePlace(a: Place, b: Place): boolean {
  return (
    a.paneType === b.paneType &&
    a.paneId === b.paneId &&
    a.workspaceId === b.workspaceId &&
    sameJson(a.config, b.config) &&
    sameJson(a.view, b.view)
  );
}

function withStop(trail: Trail, stop: Stop): Trail {
  return { ...trail, stops: { ...trail.stops, [stop.id]: stop } };
}

function childrenOf(trail: Trail, id: string): Stop[] {
  return Object.values(trail.stops).filter((stop) => stop.parentId === id);
}

function pathTo(trail: Trail, id: string): string[] {
  const path: string[] = [];
  const seen = new Set<string>();
  let at: string | null = id;
  while (at !== null && !seen.has(at) && trail.stops[at]) {
    seen.add(at);
    path.unshift(at);
    at = trail.stops[at]?.parentId ?? null;
  }
  return path;
}

// @unit navigator.trail-prune Keep the history under its cap, dropping the oldest dead branch first
// A leaf that is not on the way to the current stop goes first, oldest first. A history
// that is one straight line loses its root instead, and the next stop becomes the root.
//
// The tree is indexed once and updated as stops go, so trimming a stored tree thousands of
// stops over its cap stays fast; rescanning the tree per dropped stop took minutes.
function prune(change: TrailChange, maxStops: number): TrailChange {
  const { trail } = change;
  if (Object.keys(trail.stops).length <= maxStops) return change;
  const stops = new Map(Object.entries(trail.stops));
  const upsert = new Map(change.upsert.map((stop) => [stop.id, stop]));
  const remove = new Set(change.remove);
  const children = new Map<string, Set<string>>();
  const roots = new Set<string>();
  for (const stop of stops.values()) {
    if (stop.parentId === null) roots.add(stop.id);
    else children.set(stop.parentId, (children.get(stop.parentId) ?? new Set()).add(stop.id));
  }
  const onPath = new Set(trail.current === null ? [] : pathTo(trail, trail.current));
  const dead = new Set([...stops.keys()].filter((id) => !children.has(id) && !onPath.has(id)));
  const drop = (id: string): void => {
    stops.delete(id);
    upsert.delete(id);
    remove.add(id);
  };
  while (stops.size > maxStops) {
    let leaf: Stop | undefined;
    for (const id of dead) {
      const candidate = stops.get(id);
      if (candidate && (!leaf || candidate.at < leaf.at)) leaf = candidate;
    }
    if (leaf) {
      dead.delete(leaf.id);
      drop(leaf.id);
      roots.delete(leaf.id);
      const siblings = leaf.parentId === null ? undefined : children.get(leaf.parentId);
      siblings?.delete(leaf.id);
      if (leaf.parentId !== null && siblings?.size === 0) {
        children.delete(leaf.parentId);
        if (!onPath.has(leaf.parentId)) dead.add(leaf.parentId);
      }
      continue;
    }
    const [rootId] = roots;
    if (rootId === undefined) break;
    roots.delete(rootId);
    for (const childId of children.get(rootId) ?? []) {
      const child = stops.get(childId);
      if (!child) continue;
      const promoted = { ...child, parentId: null };
      stops.set(childId, promoted);
      upsert.set(childId, promoted);
      roots.add(childId);
    }
    children.delete(rootId);
    drop(rootId);
  }
  return {
    trail: { ...trail, stops: Object.fromEntries(stops) },
    upsert: [...upsert.values()],
    remove: [...remove],
  };
}

// @unit navigator.trail-trim Cut a stored trail down to its configured limit
// Recording prunes as it goes; a stored tree may hold more than the limit the user set
// now, so reading it trims the same way.
export function trim(trail: Trail, maxStops: number): TrailChange {
  // @call navigator.trail-prune Keep the history under its cap
  return prune({ trail, upsert: [], remove: [] }, maxStops);
}

// @unit navigator.trail-record Add the place the user is at to the history
// The same place adds nothing; every other place is a new stop below the current one, so
// one change is one stop. Going somewhere new after going back makes a second branch there.
export function record(
  trail: Trail,
  place: Place,
  { now, newId, maxStops = MAX_STOPS }: { now: number; newId: () => string; maxStops?: number },
): TrailChange {
  const current = trail.current === null ? undefined : trail.stops[trail.current];
  if (current && samePlace(current.place, place)) return NOTHING(trail);
  const created: Stop = {
    id: newId(),
    parentId: current?.id ?? null,
    place,
    at: now,
    visitedChild: null,
    anchor: lineOf(place.view),
  };
  let next = withStop(trail, created);
  const upsert = [created];
  if (current) {
    const parent: Stop = { ...current, visitedChild: created.id };
    next = withStop(next, parent);
    upsert.push(parent);
  }
  return prune({ trail: { ...next, current: created.id }, upsert, remove: [] }, maxStops);
}

/** A cursor move of this many lines or fewer, in the same file, updates the current stop instead of adding one. */
export const FOLD_LINES = 10;

function viewOf(view: Place["view"]): Readonly<Record<string, unknown>> | null {
  return typeof view === "object" && view !== null && !Array.isArray(view) ? view : null;
}

function lineOf(view: Place["view"]): number | null {
  const line = viewOf(view)?.line;
  return typeof line === "number" ? line : null;
}

// @unit navigator.trail-fold Fold a small cursor move in the same file into the current stop
// Moving the cursor around one file is not a new place. A move within FOLD_LINES lines of the
// stop's anchor (the line it was created at), or a column change on that line, updates the
// stop, so Back returns to where the user last was in that file and the history keeps one stop
// per visit. The anchor does not move with the fold, so a long walk in small steps still
// breaks off into a new stop once it is FOLD_LINES away from where the stop began. Another
// file or another pane is a new stop, and so is a place that is the same as the current one.
// A stop with no anchor (its pane had no file position) takes the first position in the same
// pane as its anchor.
export function foldPlace(trail: Trail, stop: Stop, place: Place): TrailChange | null {
  if (samePlace(stop.place, place)) return null;
  if (
    stop.place.paneId !== place.paneId ||
    stop.place.paneType !== place.paneType ||
    stop.place.workspaceId !== place.workspaceId ||
    !sameJson(stop.place.config, place.config)
  ) {
    return null;
  }
  const to = lineOf(place.view);
  if (to === null) return null;
  if (stop.anchor === null) {
    if (stop.place.view !== null) return null;
  } else {
    if (Math.abs(to - stop.anchor) > FOLD_LINES) return null;
    if (!sameJson(viewOf(stop.place.view)?.path, viewOf(place.view)?.path)) return null;
  }
  const updated: Stop = { ...stop, place, anchor: stop.anchor ?? to };
  return { trail: withStop(trail, updated), upsert: [updated], remove: [] };
}

// @unit navigator.trail-go-to Move to a stop and remember the way, so Forward follows it
// Every stop on the way from the root remembers which child leads here, so after a
// click on a branch, Forward at each fork on it takes that branch.
export function goTo(trail: Trail, id: string): TrailChange | null {
  if (!trail.stops[id]) return null;
  let next: Trail = { ...trail, current: id };
  const upsert: Stop[] = [];
  const path = pathTo(trail, id);
  path.forEach((at, index) => {
    const stop = next.stops[at];
    const child = path[index + 1];
    if (!stop || child === undefined || stop.visitedChild === child) return;
    const updated = { ...stop, visitedChild: child };
    next = withStop(next, updated);
    upsert.push(updated);
  });
  return { trail: next, upsert, remove: [] };
}

// @unit navigator.trail-back-target Find the stop this one came from
// The parent of the current stop; the root has none.
export function backTarget(trail: Trail): string | null {
  const current = trail.current === null ? undefined : trail.stops[trail.current];
  return current?.parentId ?? null;
}

// @unit navigator.trail-forward-target Pick the child Forward follows
// The child last visited; a stop never walked through offers its newest child.
export function forwardTarget(trail: Trail): string | null {
  const current = trail.current === null ? undefined : trail.stops[trail.current];
  if (!current) return null;
  if (current.visitedChild !== null && trail.stops[current.visitedChild]) {
    return current.visitedChild;
  }
  const newest = childrenOf(trail, current.id).sort((a, b) => b.at - a.at)[0];
  return newest?.id ?? null;
}

// @unit navigator.trail-open-stop-behind Find the nearest stop, from the current one up, whose pane is still open
// The current stop first, then each stop it came from; null when no stop on that way has
// a pane the caller counts as open.
export function openStopBehind(trail: Trail, isOpen: (paneId: string) => boolean): string | null {
  if (trail.current === null) return null;
  const way = pathTo(trail, trail.current).reverse();
  return way.find((id) => isOpen(trail.stops[id]?.place.paneId ?? "")) ?? null;
}

// @unit navigator.trail-replace-place Put a new place on a stop
// For a restore that had to open a new pane, and for a pane settling onto the place it
// was restored to; the stop keeps its place in the tree.
export function replacePlace(trail: Trail, id: string, place: Place): TrailChange {
  const stop = trail.stops[id];
  if (!stop) return NOTHING(trail);
  const updated = { ...stop, place };
  return { trail: withStop(trail, updated), upsert: [updated], remove: [] };
}
