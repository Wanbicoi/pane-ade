import {
  type LayoutDir,
  type LayoutNode,
  type PaneDropZone,
  paneOfTab,
  panesOf,
  type StackHeader,
  type StackNode,
  type Tab,
  tabKey,
  tabPanes,
} from "@pane-ade/core";

export const SIDES = ["left", "right", "top", "bottom"] as const;

export type Side = (typeof SIDES)[number];

/** Rings of a frame deeper than this many ring-owning levels start collapsed, until hovered. */
const VISIBLE_RING_DEPTH = 3;

/**
 * The drop a zone stands for, as `pane.move` and `pane.create` take it. `paneId` is the pane that
 * places it in the tree; `tabId` names the layout tab it lands beside or in, when that is not a pane tab.
 */
export interface ZoneDrop {
  paneId: string;
  zone: PaneDropZone;
  tabId?: string;
  /** The edge lands around the whole tree of the surface, not beside a stack. */
  surfaceEdge?: boolean;
}

/**
 * Where a zone puts a new child of a split of the same direction: its index in the split's
 * children once added, and the index (in the children before it) of the neighbour whose share it halves.
 */
export interface SiblingSlot {
  path: string;
  index: number;
  neighbour: number;
}

export const ZONE_KINDS = ["gutter", "slot", "inner", "center", "content", "surface"] as const;

export type ZoneKind = (typeof ZONE_KINDS)[number];

export interface Zone {
  kind: ZoneKind;
  side?: Side;
  drop: ZoneDrop;
  sibling?: SiblingSlot;
  /** A drop here would land inside what the user drags: the guide draws it dimmed and takes no drop. */
  disabled: boolean;
}

export interface Ring {
  side: Side;
  zone: Zone;
  collapsed: boolean;
}

export interface GuideSplit {
  type: "split";
  path: string;
  dir: LayoutDir;
  rings: Ring[];
  children: Array<{ slot: Zone | null; node: GuideStack }>;
}

export interface GuideStack {
  type: "stack";
  path: string;
  /** The key of the first tab: it names the group. */
  key: string;
  header: StackHeader | undefined;
  tabs: readonly Tab[];
  active: string;
  /** The pane that places a drop beside the group, with the layout tab when the active tab is one. */
  anchor: { paneId: string; tabId?: string } | null;
  rings: Ring[];
  /** Splits only the active pane tab, on a group of two or more tabs. */
  inner: Ring[];
  /** A tab inside the active tab, on a group of two or more tabs. */
  center: Zone | null;
  /** The layout a shown layout tab holds, drawn inside the group. */
  nested: GuideNode | null;
  /** The shown layout tab's key, when the group shows one. */
  nestedTabId?: string;
}

export type GuideNode = GuideSplit | GuideStack;

const PARALLEL: Record<LayoutDir, readonly Side[]> = {
  horizontal: ["left", "right"],
  vertical: ["top", "bottom"],
};

const EDGE_DIR: Record<Side, LayoutDir> = {
  left: "horizontal",
  right: "horizontal",
  top: "vertical",
  bottom: "vertical",
};

const isBefore = (side: Side): boolean => side === "left" || side === "top";

/** What a build needs to know about the drag, or none for an explicit arrange with nothing in hand. */
interface BuildContext {
  /** The panes the user drags: a zone that places beside one of them is disabled. */
  carried: ReadonlySet<string>;
}

// The pane and layout tab that place a drop beside a stack: the shown tab, unless that is carried
// and another tab is not
function anchorOf(stack: StackNode, carried: ReadonlySet<string>): GuideStack["anchor"] {
  const free = (tab: Tab): boolean => !tabPanes(tab).some((id) => carried.has(id));
  const shown = stack.tabs.find((tab) => tabKey(tab) === stack.active);
  const tab = shown && free(shown) ? shown : (stack.tabs.find(free) ?? shown);
  const paneId = tab && paneOfTab(tab);
  if (!tab || paneId === undefined) return null;
  return "layout" in tab ? { paneId, tabId: tab.id } : { paneId };
}

/** What a zone is, beyond the drop it stands for. */
interface ZoneSpec {
  kind: ZoneKind;
  drop: ZoneDrop | null;
  side?: Side;
  sibling?: SiblingSlot;
}

function zone(ctx: BuildContext, spec: ZoneSpec): Zone {
  const { kind, drop, ...extra } = spec;
  // A zone with no pane to place it is disabled, and so is one that places beside what is dragged.
  const disabled = drop === null || ctx.carried.has(drop.paneId);
  return { kind, drop: drop ?? { paneId: "", zone: "center" }, disabled, ...extra };
}

function ring(side: Side, zoneOfSide: Zone, depth: number): Ring {
  return { side, zone: zoneOfSide, collapsed: depth >= VISIBLE_RING_DEPTH };
}

function inZone(side: Side): PaneDropZone {
  return `in-${side}`;
}

/** How a split's own ring places a new group: around the surface, or at the edge of a layout tab. */
type RingKind =
  | { kind: "surface"; paneId: string | undefined }
  | { kind: "content"; tab: string; paneId: string | undefined };

/** Where a node sits in the build: its path, the sides its parent covers, how a split's ring drops, and the ring depth. */
interface Frame {
  path: string;
  covered: ReadonlySet<Side>;
  how: RingKind;
  depth: number;
}

// The pane that places a surface-edge drop: any pane of the tree that is not carried
function freePane(root: LayoutNode, carried: ReadonlySet<string>): string | undefined {
  const all = panesOf(root);
  return all.find((id) => !carried.has(id)) ?? all[0];
}

function splitRings(
  split: { dir: LayoutDir; count: number },
  frame: Frame,
  ctx: BuildContext,
): Ring[] {
  const { how, path, depth } = frame;
  return SIDES.map((side) => {
    const paneId = how.paneId;
    const drop: ZoneDrop | null =
      paneId === undefined
        ? null
        : how.kind === "surface"
          ? { paneId, zone: side, surfaceEdge: true }
          : { paneId, zone: inZone(side), tabId: how.tab };
    const along = EDGE_DIR[side] === split.dir;
    const sibling: SiblingSlot | undefined = along
      ? isBefore(side)
        ? { path, index: 0, neighbour: 0 }
        : { path, index: split.count, neighbour: split.count - 1 }
      : undefined;
    const kind = how.kind === "surface" ? "surface" : "content";
    return ring(side, zone(ctx, { kind, drop, side, ...(sibling ? { sibling } : {}) }), depth);
  });
}

function build(node: LayoutNode, frame: Frame, ctx: BuildContext): GuideNode {
  if (node.type !== "split") return buildStack(node, frame, ctx);
  const { path, depth } = frame;
  const own = splitRings({ dir: node.dir, count: node.children.length }, frame, ctx).filter(
    (entry) => !frame.covered.has(entry.side),
  );
  const parallel = new Set(PARALLEL[node.dir]);
  const nextDepth = own.length > 0 ? depth + 1 : depth;
  const after: Side = node.dir === "horizontal" ? "right" : "bottom";
  const children = node.children.flatMap((child, index) => {
    const built = build(
      child,
      { path: `${path}-${index}`, covered: parallel, how: frame.how, depth: nextDepth },
      ctx,
    );
    if (built.type !== "stack") return [];
    const before = node.children[index - 1];
    const previous = index > 0 && before?.type === "stack" ? anchorOf(before, ctx.carried) : null;
    const slot =
      index > 0
        ? zone(ctx, {
            kind: "slot",
            drop:
              previous === null
                ? null
                : {
                    paneId: previous.paneId,
                    zone: after,
                    ...(previous.tabId ? { tabId: previous.tabId } : {}),
                  },
            side: after,
            sibling: { path, index, neighbour: index - 1 },
          })
        : null;
    return [{ slot, node: built }];
  });
  return { type: "split", path, dir: node.dir, rings: own, children };
}

function buildStack(stack: StackNode, frame: Frame, ctx: BuildContext): GuideStack {
  const { path, covered, depth } = frame;
  const first = stack.tabs[0];
  const anchor = anchorOf(stack, ctx.carried);
  const shown = stack.tabs.find((tab) => tabKey(tab) === stack.active) ?? first;
  const dropAt = (zoneName: PaneDropZone): ZoneDrop | null =>
    anchor === null
      ? null
      : {
          paneId: anchor.paneId,
          zone: zoneName,
          ...(anchor.tabId ? { tabId: anchor.tabId } : {}),
        };
  const rings = SIDES.filter((side) => !covered.has(side)).map((side) =>
    ring(side, zone(ctx, { kind: "gutter", drop: dropAt(side), side }), depth),
  );
  const nextDepth = rings.length > 0 ? depth + 1 : depth;
  const multi = stack.tabs.length > 1;
  // The inner ring and the middle only exist on a pane tab: a layout tab draws its own ring.
  const onPane = shown !== undefined && "pane" in shown;
  const paneAnchor = anchor && !anchor.tabId ? anchor : null;
  const inner =
    multi && onPane && paneAnchor
      ? SIDES.map((side) =>
          ring(
            side,
            zone(ctx, {
              kind: "inner",
              drop: { paneId: paneAnchor.paneId, zone: inZone(side) },
              side,
            }),
            VISIBLE_RING_DEPTH,
          ),
        )
      : [];
  const center =
    multi && onPane && paneAnchor
      ? zone(ctx, { kind: "center", drop: { paneId: paneAnchor.paneId, zone: "in-center" } })
      : null;
  const layoutTab = shown && "layout" in shown ? shown : undefined;
  const nested = layoutTab
    ? build(
        layoutTab.layout,
        {
          path: `${path}-${layoutTab.id}`,
          covered: new Set(),
          how: {
            kind: "content",
            tab: layoutTab.id,
            paneId: paneOfTab(layoutTab) ?? freePane(layoutTab.layout, ctx.carried),
          },
          depth: nextDepth,
        },
        ctx,
      )
    : null;
  return {
    type: "stack",
    path,
    key: first ? tabKey(first) : path,
    header: stack.header,
    tabs: stack.tabs,
    active: stack.active,
    anchor,
    rings,
    inner,
    center,
    nested,
    ...(layoutTab ? { nestedTabId: layoutTab.id } : {}),
  };
}

// @unit client.arrange-build Build the guide of a surface's layout: its groups, strips and every zone a drop can land on
// A stack is a group; a split is drawn by its parent group (a split inside a layout tab) or as the
// surface itself. A side parallel to a split's direction is covered for its children (the split's own
// ring at the ends, a shared slot between two), so only the perpendicular sides get a ring of their own
// and no two zones give the same result. Rings of frames more than `VISIBLE_RING_DEPTH` levels
// down start collapsed. Zones that would drop beside what the user carries are disabled. `path` names
// the root as the layout view does, so each frame can read the share of its panel.
export function buildGuide(
  root: LayoutNode,
  carried: ReadonlySet<string> = new Set(),
  path = "root",
): GuideNode {
  const how: RingKind = { kind: "surface", paneId: freePane(root, carried) };
  return build(root, { path, covered: new Set(), how, depth: 0 }, { carried });
}

// @unit client.arrange-group-panes List the panes a group holds in every tab, nested layouts included; empty when there is no such group
// A group is named by the key of its first tab.
export function groupPanes(root: LayoutNode | null | undefined, key: string): string[] {
  if (!root) return [];
  if (root.type === "split") return root.children.flatMap((child) => groupPanes(child, key));
  const first = root.tabs[0];
  if (first && tabKey(first) === key) return root.tabs.flatMap(tabPanes);
  return root.tabs.flatMap((tab) => ("layout" in tab ? groupPanes(tab.layout, key) : []));
}

/** The wire of a zone: what `pane.move` takes besides the moved pane. */
export function zoneDropParams(drop: ZoneDrop): {
  targetId: string;
  zone: PaneDropZone;
  targetTabId?: string;
  surfaceEdge?: boolean;
} {
  return {
    targetId: drop.paneId,
    zone: drop.zone,
    ...(drop.tabId === undefined ? {} : { targetTabId: drop.tabId }),
    ...(drop.surfaceEdge ? { surfaceEdge: true } : {}),
  };
}

/** A new sibling's size: half of its neighbour's share, which the neighbour gives up. */
export function sizesWithSibling(
  sizes: readonly number[],
  neighbour: number,
  index: number,
): number[] {
  const next = [...sizes];
  const share = (next[neighbour] ?? 100 / Math.max(1, next.length)) / 2;
  next[neighbour] = share;
  next.splice(index, 0, share);
  return next;
}

/** A surface the guide draws: its id and its tree. */
export interface GuideSurfaceRoot {
  id: string;
  root: LayoutNode | null;
}
