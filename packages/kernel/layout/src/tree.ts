import {
  type LayoutDir,
  type LayoutNode,
  mapTabs,
  newId,
  PaneAdeError,
  type PaneDropZone,
  type StackHeader,
  type StackNode,
  stackOf,
  stacksOf,
  type Tab,
  tabKey,
  withTabBeside,
} from "@pane-ade/core";
import { assertDistinctTabKeys } from "@pane-ade/core/schema";

export const MAX_DEPTH = 24;

// Whether the node is a stack with the tab `key` (a pane id or a layout tab's id) among its own tabs
function stackHas(node: LayoutNode, key: string): boolean {
  return node.type === "stack" && node.tabs.some((tab) => tabKey(tab) === key);
}

// The one-tab stack a tab sits in: a lone pane, or a lone layout tab
function stackOfTab(tab: Tab): StackNode {
  return { type: "stack", tabs: [tab], active: tabKey(tab) };
}

function settleTab(tab: Tab): Tab {
  if ("pane" in tab) return tab;
  const { layout } = tab;
  const [only] = layout.type === "stack" ? layout.tabs : [];
  if (layout.type === "stack" && layout.tabs.length === 1 && only && "pane" in only) return only;
  return tab;
}

function mapLayoutTabs(
  stack: StackNode,
  change: (layout: LayoutNode) => LayoutNode | null,
): StackNode {
  const mapped = mapTabs(stack, (tab) => {
    if ("pane" in tab) return tab;
    const layout = change(tab.layout);
    if (layout === null) return null;
    return layout === tab.layout ? tab : settleTab({ ...tab, layout });
  });
  // NOTE: A stack always keeps a tab here: callers never empty a stack through its layout tabs alone.
  return mapped ?? stack;
}

// @unit layout.find-tab-in-tree Find a tab by its key: a pane tab by its pane id, a layout tab by its id
// Searches every stack, layout tabs included. Null when no tab has the key.
/** @public */
export function findTabInTree(root: LayoutNode, key: string): Tab | null {
  if (root.type === "split") {
    for (const child of root.children) {
      const found = findTabInTree(child, key);
      if (found) return found;
    }
    return null;
  }
  const own = root.tabs.find((tab) => tabKey(tab) === key);
  if (own) return own;
  for (const tab of root.tabs) {
    const found = "layout" in tab ? findTabInTree(tab.layout, key) : null;
    if (found) return found;
  }
  return null;
}

// @unit layout.remove-tab-from-tree Remove a tab from the layout tree, a pane tab or a layout tab, by its key
// Recurses into layout tabs; a layout left without tabs drops its tab.
export function removeTabFromTree(root: LayoutNode, key: string): LayoutNode | null {
  if (root.type === "stack") {
    return mapTabs(root, (tab) => {
      if (tabKey(tab) === key) return null;
      if ("pane" in tab) return tab;
      // @call layout.remove-tab-from-tree Prune the nested layout of a tab
      const layout = removeTabFromTree(tab.layout, key);
      if (layout === null) return null;
      return layout === tab.layout ? tab : settleTab({ ...tab, layout });
    });
  }
  // @call layout.remove-tab-from-tree Prune child trees
  const children = root.children
    .map((child) => removeTabFromTree(child, key))
    .filter((child): child is LayoutNode => child !== null);
  if (children.length === 0) return null;
  const [only] = children;
  if (children.length === 1 && only) return only;
  return { type: "split", dir: root.dir, children };
}

// @unit layout.split-beside-in-tree Insert a pane as a new stack right after an existing pane's stack
// A parent split of the requested direction takes it as one more child, so a side stays one flat
// strip; otherwise the source's stack becomes a split of both, which the normalizer wraps into a
// tab group of its own.
export function splitBesideInTree(
  root: LayoutNode,
  sourcePaneId: string,
  newPaneId: string,
  dir: LayoutDir,
): LayoutNode {
  return insertBeside(root, stackOf(newPaneId), { targetKey: sourcePaneId, dir, place: "after" });
}

// @unit layout.nest-split-in-tree Split a pane inside its own tab: the tab becomes a layout tab holding the pane and the new one side by side
// Unlike `nest` (horizontal only, and an edge zone in a lone stack is a plain split), the direction
// is the caller's in every stack, so the split stays inside the tab the pane showed.
export function nestSplitInTree(
  root: LayoutNode,
  sourcePaneId: string,
  newPaneId: string,
  dir: LayoutDir,
): LayoutNode {
  return nestBeside(root, stackOf(newPaneId), {
    targetKey: sourcePaneId,
    dir,
    place: "after",
    activate: true,
  });
}

// The innermost stack that holds the tab `key`, found through layout tabs too
function stackHoldingKey(root: LayoutNode, key: string): StackNode | null {
  if (root.type === "split") {
    for (const child of root.children) {
      const found = stackHoldingKey(child, key);
      if (found) return found;
    }
    return null;
  }
  if (stackHas(root, key)) return root;
  for (const tab of root.tabs) {
    const found = "layout" in tab ? stackHoldingKey(tab.layout, key) : null;
    if (found) return found;
  }
  return null;
}

// @unit layout.carried-stack The tabs a move carries, as one stack: the tab alone, or with `wholeStack` every tab of its stack
// Null when no tab has the key. The carried stack keeps its active tab and its strip position,
// so a whole group lands as it was. A single tab is carried as a one-tab stack.
export function carriedStack(
  root: LayoutNode,
  key: string,
  { wholeStack = false }: { wholeStack?: boolean } = {},
): StackNode | null {
  const tab = findTabInTree(root, key);
  if (!tab) return null;
  return wholeStack ? stackHoldingKey(root, key) : stackOfTab(tab);
}

// Whether the carried tabs may land beside the target tab: false for an unknown target, a drop on
// the carried tabs themselves, or a target inside a carried layout tab. `key` names the tab
// the move lands beside, `paneId` the pane that places it in the tree.
function placeable(
  root: LayoutNode,
  carried: StackNode,
  target: { key: string; paneId: string },
): boolean {
  if (!hasPane(root, target.paneId) || !findTabInTree(root, target.key)) return false;
  return carried.tabs.every((tab) => {
    const key = tabKey(tab);
    if (key === target.key || key === target.paneId) return false;
    return (
      !("layout" in tab) ||
      !(hasPane(tab.layout, target.paneId) || findTabInTree(tab.layout, target.key))
    );
  });
}

// @unit layout.lift-carried Take carried tabs out of a tree, or null when nothing is left
export function liftCarried(root: LayoutNode, carried: StackNode): LayoutNode | null {
  let rest: LayoutNode | null = root;
  for (const tab of carried.tabs) {
    // @call layout.remove-tab-from-tree Lift each carried tab out
    rest = rest && removeTabFromTree(rest, tabKey(tab));
  }
  return rest;
}

/** Where a move lands: `targetId` is the target pane, `targetTabId` the layout tab it names instead. */
interface TabMoveOptions {
  activate?: boolean;
  targetTabId?: string;
  /** Carries every tab of the stack holding the moved tab. */
  wholeStack?: boolean;
  /** An edge zone lands around the whole tree the target sits in, not beside its stack. */
  surfaceEdge?: boolean;
}

/** Which side of its target a moved stack lands on. */
type Place = "before" | "after";

/** Where a carried stack lands in the tab of `targetKey`: which way it splits it, on which side, and whether it shows. */
interface Placement {
  targetKey: string;
  dir: LayoutDir;
  place: Place;
  activate: boolean;
}

// Insert the carried tabs into a stack beside the tab `targetKey`; the carried active tab shows
// unless `activate` is false.
function seatBeside(
  stack: StackNode,
  carried: StackNode,
  at: Pick<Placement, "targetKey" | "place" | "activate">,
): StackNode {
  const index =
    stack.tabs.findIndex((tab) => tabKey(tab) === at.targetKey) + (at.place === "after" ? 1 : 0);
  const tabs = [...stack.tabs];
  tabs.splice(index, 0, ...carried.tabs);
  return { ...stack, tabs, active: at.activate ? carried.active : stack.active };
}

/** A drop of carried tabs: the target pane, the zone, and the move's options. */
type TabDrop = TabMoveOptions & { targetId: string; zone: PaneDropZone };

// @unit layout.place-in-tree Land carried tabs beside, in or around a target tab of a tree that no longer holds them
// Tab zones and `center` seat the tabs in the target's stack; an edge zone makes them a new
// stack beside the target's stack, joining the parent when the directions match; `nest` and `in-`
// zones work inside the target's tab: `nest` turns a pane tab into a layout of both side by side,
// `in-center` makes the tabs inner tabs of the target (a plain tab after it when the stack has no
// other tab), and an `in-` edge splits the target's tab when its stack has other tabs. A target layout
// tab takes the tab zones, the plain edges (beside its stack) and the `in-` zones, which add a stack at
// that edge of the layout's own split. With `surfaceEdge` an edge zone lands around the whole tree.
// Throws for an unknown target, and for a nest on a layout tab.
export function placeInTree(rest: LayoutNode, carried: StackNode, drop: TabDrop): LayoutNode {
  const { zone, activate = true } = drop;
  const targetKey = drop.targetTabId ?? drop.targetId;
  const target = findTabInTree(rest, targetKey);
  if (!target) throw new PaneAdeError(`the drop target has no tab: ${targetKey}`);
  const layoutTarget = "layout" in target;
  if (zone === "tab-before") {
    return mapStackOf(rest, targetKey, (stack) =>
      seatBeside(stack, carried, { targetKey, place: "before", activate }),
    );
  }
  if (zone === "tab-after" || zone === "center") {
    return mapStackOf(rest, targetKey, (stack) =>
      seatBeside(stack, carried, { targetKey, place: "after", activate }),
    );
  }
  if (zone === "nest") {
    if (layoutTarget) throw new PaneAdeError("a layout tab cannot be nested into");
    return nestBeside(rest, carried, { targetKey, dir: "horizontal", place: "after", activate });
  }
  // NOTE: With no other tab to tell apart, an inner tab group is the same as an outer tab.
  const lone = (stackHoldingKey(rest, targetKey)?.tabs.length ?? 0) <= 1;
  if (zone === "in-center") {
    return lone
      ? placeInTree(rest, carried, { ...drop, zone: "tab-after" })
      : nestTabsBeside(rest, carried, { targetKey, activate });
  }
  const edge = zone.replace("in-", "");
  const dir: LayoutDir = edge === "left" || edge === "right" ? "horizontal" : "vertical";
  const place: Place = edge === "left" || edge === "top" ? "before" : "after";
  const at: Placement = { targetKey, dir, place, activate };
  const inner = zone.startsWith("in-");
  if (drop.surfaceEdge && !inner) return aroundRoot(rest, carried, at);
  if (layoutTarget && inner) return addInsideLayoutTab(rest, carried, at);
  // NOTE: An inner zone splits inside the target's tab; with no other tab to tell apart, that is
  // the same as splitting the stack, so it stays a plain split.
  if (inner && !lone) return nestBeside(rest, carried, at);
  return insertBeside(rest, carried, at);
}

// @unit layout.move-tab-in-tree Move a tab, or every tab of its stack, beside a pane, group it with the pane as tabs, or nest it with the pane
// The carried tabs are lifted out and placed (`placeInTree`). A layout tab moves as one tab, with its
// whole subtree; with `wholeStack` the tab's stack moves with every tab it holds, so a group keeps
// its strip. An unknown key or target, a self-drop, or a target inside the moved tabs is a no-op,
// and so is a nest into a layout tab.
export function moveTabInTree(
  root: LayoutNode,
  key: string,
  targetId: string,
  zone: PaneDropZone,
  options: TabMoveOptions = {},
): LayoutNode {
  const targetKey = options.targetTabId ?? targetId;
  const carried = carriedStack(root, key, options);
  if (!carried || !placeable(root, carried, { key: targetKey, paneId: targetId })) return root;
  if (zone === "nest" && targetKey !== targetId) return root;
  const rest = liftCarried(root, carried);
  if (!rest) return root;
  return placeInTree(rest, carried, { ...options, targetId, zone });
}

// @unit layout.nest-tab-in-tree Turn the target pane's tab into a nested layout that also holds the moved tab
// The moved tab is lifted out first, then lands after the target in a
// horizontal split. The new layout tab becomes the active tab of the target's
// stack, unless `activate` is false: the stack then keeps showing what it showed.
// A self-nest, an unknown key or target, or a target inside the moved layout tab is a no-op.
/** @public */
export function nestTabInTree(
  root: LayoutNode,
  key: string,
  targetId: string,
  { activate = true }: { activate?: boolean } = {},
): LayoutNode {
  return moveTabInTree(root, key, targetId, "nest", { activate });
}

// The active key after the target's tab became the layout tab `id`: the layout tab, or the
// tab the stack showed when the edit must not switch tabs.
function nestedActive(
  stack: StackNode,
  id: string,
  at: Pick<Placement, "targetKey" | "activate">,
): string {
  return at.activate || stack.active === at.targetKey ? id : stack.active;
}

// Replace the target tab by a layout tab holding the target and the carried stack side by side;
// `place` before puts the carried stack first. The new tab becomes active, unless `activate`
// is false and the stack showed another tab; it follows the target's tab when that was shown.
function nestBeside(root: LayoutNode, carried: StackNode, at: Placement): LayoutNode {
  return mapStackOf(root, at.targetKey, (stack) => {
    const id = newId("tabs");
    const tabs = stack.tabs.map((tab): Tab => {
      if (tabKey(tab) !== at.targetKey) return tab;
      const pair = [stackOfTab(tab), carried];
      const children = at.place === "before" ? pair.reverse() : pair;
      return { id, layout: { type: "split", dir: at.dir, children } };
    });
    return { ...stack, tabs, active: nestedActive(stack, id, at) };
  });
}

// Replace the target tab by a layout tab holding one stack of the target and the carried tabs
// as tabs, so they land as inner tabs of the target's tab. The new tab becomes active,
// unless `activate` is false; the inner stack then keeps showing the target.
function nestTabsBeside(
  root: LayoutNode,
  carried: StackNode,
  at: Pick<Placement, "targetKey" | "activate">,
): LayoutNode {
  return mapStackOf(root, at.targetKey, (stack) => {
    const id = newId("tabs");
    const tabs = stack.tabs.map((tab): Tab => {
      if (tabKey(tab) !== at.targetKey) return tab;
      const inner: StackNode = {
        type: "stack",
        tabs: [tab, ...carried.tabs],
        active: at.activate ? carried.active : at.targetKey,
      };
      return { id, layout: inner };
    });
    return { ...stack, tabs, active: nestedActive(stack, id, at) };
  });
}

// Put the carried stack at an edge of the whole tree: one more child of a root split of the same
// direction, else a split of the whole tree and the carried stack.
function aroundRoot(
  root: LayoutNode,
  carried: StackNode,
  at: Pick<Placement, "dir" | "place">,
): LayoutNode {
  const children = root.type === "split" && root.dir === at.dir ? root.children : [root];
  return {
    type: "split",
    dir: at.dir,
    children: at.place === "before" ? [carried, ...children] : [...children, carried],
  };
}

// Add the carried stack at an edge of the layout a layout tab holds: one more child of its split
// when the directions match, else a split of the whole layout and the carried stack.
function addInsideLayoutTab(root: LayoutNode, carried: StackNode, at: Placement): LayoutNode {
  return mapStackOf(root, at.targetKey, (stack) => {
    const tabs = stack.tabs.map((tab): Tab => {
      if (tabKey(tab) !== at.targetKey || !("layout" in tab)) return tab;
      const { layout } = tab;
      const children =
        layout.type === "split" && layout.dir === at.dir ? layout.children : [layout];
      const grown = at.place === "before" ? [carried, ...children] : [...children, carried];
      return { ...tab, layout: { type: "split", dir: at.dir, children: grown } };
    });
    return { ...stack, tabs, active: at.activate ? at.targetKey : stack.active };
  });
}

// Whether a stack of the layout has a layout tab that holds the pane
function hasNestedHolding(layout: LayoutNode, paneId: string): boolean {
  return stacksOf(layout).some((stack) =>
    stack.tabs.some((tab) => "layout" in tab && hasPane(tab.layout, paneId)),
  );
}

// @unit layout.unnest-pane-in-tree Replace the innermost layout tab around a pane by the panes it holds, as plain tabs
// The panes keep their reading order and keep the stack position of the layout
// tab; the pane asked about becomes active. A pane outside every layout tab is a no-op.
/** @public */
export function unnestPaneInTree(root: LayoutNode, paneId: string): LayoutNode {
  if (root.type === "split") {
    return { ...root, children: root.children.map((child) => unnestPaneInTree(child, paneId)) };
  }
  const nested = root.tabs.find((tab) => "layout" in tab && hasPane(tab.layout, paneId));
  if (!nested || !("layout" in nested)) return root;
  if (hasNestedHolding(nested.layout, paneId)) {
    return mapLayoutTabs(root, (layout) => unnestPaneInTree(layout, paneId));
  }
  const panes: Tab[] = [];
  const walk = (node: LayoutNode): void => {
    if (node.type === "split") {
      for (const child of node.children) walk(child);
      return;
    }
    for (const tab of node.tabs) {
      if ("pane" in tab) panes.push(tab);
      else walk(tab.layout);
    }
  };
  walk(nested.layout);
  const tabs = root.tabs.flatMap((tab) => (tab === nested ? panes : [tab]));
  return { ...root, tabs, active: root.active === nested.id ? paneId : root.active };
}

// @unit layout.rename-tab-in-tree Name or unname a pane's own tab
// An undefined title removes the name, so the tab is labelled by its pane again. A pane with no tab
// of its own is a no-op. The tab's name is stored on its entry in the tree, not on the pane.
function renameTabInTree(root: LayoutNode, paneId: string, title: string | undefined): LayoutNode {
  if (root.type === "split") {
    return {
      ...root,
      children: root.children.map((child) => renameTabInTree(child, paneId, title)),
    };
  }
  const tabs = root.tabs.map((tab): Tab => {
    if ("layout" in tab) return { ...tab, layout: renameTabInTree(tab.layout, paneId, title) };
    if (tab.pane !== paneId) return tab;
    const { title: _previous, ...rest } = tab;
    return title === undefined ? rest : { ...rest, title };
  });
  return { ...root, tabs };
}

// @unit layout.rename-layout-tab-in-tree Name or unname the innermost layout tab around a pane
// A null title removes the name, so the tab is labelled by its panes again. A
// pane outside every layout tab is a no-op.
/** @public */
export function renameLayoutTabInTree(
  root: LayoutNode,
  paneId: string,
  title: string | null,
): LayoutNode {
  if (root.type === "split") {
    return {
      ...root,
      children: root.children.map((child) => renameLayoutTabInTree(child, paneId, title)),
    };
  }
  const nested = root.tabs.find((tab) => "layout" in tab && hasPane(tab.layout, paneId));
  if (!nested || !("layout" in nested)) return root;
  if (hasNestedHolding(nested.layout, paneId)) {
    return mapLayoutTabs(root, (layout) => renameLayoutTabInTree(layout, paneId, title));
  }
  const { title: _previous, ...rest } = nested;
  const renamed: Tab = title === null ? rest : { ...rest, title };
  return { ...root, tabs: root.tabs.map((tab) => (tab === nested ? renamed : tab)) };
}

function hasPane(node: LayoutNode, paneId: string): boolean {
  if (node.type === "stack") {
    return (
      node.tabs.some((tab) => "pane" in tab && tab.pane === paneId) ||
      node.tabs.some((tab) => "layout" in tab && hasPane(tab.layout, paneId))
    );
  }
  return node.children.some((child) => hasPane(child, paneId));
}

// Put the carried stack beside the stack that holds the tab `targetKey`; a parent split of the
// same direction takes it as one more child, any other parent gets a split that the normalizer
// wraps into a group of its own.
function insertBeside(
  node: LayoutNode,
  carried: StackNode,
  at: Pick<Placement, "targetKey" | "dir" | "place">,
): LayoutNode {
  const { targetKey, dir, place } = at;
  if (node.type === "stack") {
    if (!stackHas(node, targetKey)) {
      return mapLayoutTabs(node, (layout) => insertBeside(layout, carried, at));
    }
    return { type: "split", dir, children: place === "before" ? [carried, node] : [node, carried] };
  }
  const index = node.children.findIndex((c) => stackHas(c, targetKey));
  if (index >= 0 && node.dir === dir) {
    const children = [...node.children];
    children.splice(place === "before" ? index : index + 1, 0, carried);
    return { type: "split", dir: node.dir, children };
  }
  return {
    type: "split",
    dir: node.dir,
    children: node.children.map((child) => insertBeside(child, carried, at)),
  };
}

// @unit layout.append-stack-to-tree Append a stack to the layout tree as a new stack of its own
export function appendStackToTree(
  root: LayoutNode | null,
  stack: StackNode,
  dir: LayoutDir = "horizontal",
): LayoutNode {
  if (root === null) return stack;
  if (root.type === "stack") return { type: "split", dir, children: [root, stack] };
  return { ...root, children: [...root.children, stack] };
}

// @unit layout.append-tab-to-tree Append a tab to the layout tree as a new stack
export function appendTabToTree(
  root: LayoutNode | null,
  tab: Tab,
  dir: LayoutDir = "horizontal",
): LayoutNode {
  // @call layout.append-stack-to-tree Give the tab a stack of its own
  return appendStackToTree(root, stackOfTab(tab), dir);
}

// Apply `change` to the innermost stack that holds the tab `key`, a pane tab by its pane id or a layout tab by its id.
function mapStackOf(
  node: LayoutNode,
  key: string,
  change: (stack: StackNode) => LayoutNode,
): LayoutNode {
  if (node.type === "stack") {
    if (node.tabs.some((tab) => tabKey(tab) === key)) return change(node);
    return mapLayoutTabs(node, (layout) => mapStackOf(layout, key, change));
  }
  return { ...node, children: node.children.map((child) => mapStackOf(child, key, change)) };
}

// @unit layout.seat-tab-in-tree Add a tab, a pane or a layout tab, as the last tab of an existing pane's stack
// The new tab becomes the active one, unless `activate` is false. An unknown anchor is a no-op.
function seatTabInTree(
  root: LayoutNode,
  anchorPaneId: string,
  tab: Tab,
  { activate = true }: { activate?: boolean } = {},
): LayoutNode {
  return mapStackOf(root, anchorPaneId, (stack) => ({
    ...stack,
    tabs: [...stack.tabs, tab],
    active: activate ? tabKey(tab) : stack.active,
  }));
}

// @unit layout.seat-stack-in-tree Add every tab of a stack as the last tabs of an existing tab's stack
// The carried active tab becomes the active one, unless `activate` is false. An unknown anchor is a no-op.
export function seatStackInTree(
  root: LayoutNode,
  anchorKey: string,
  carried: StackNode,
  { activate = true }: { activate?: boolean } = {},
): LayoutNode {
  return mapStackOf(root, anchorKey, (stack) => ({
    ...stack,
    tabs: [...stack.tabs, ...carried.tabs],
    active: activate ? carried.active : stack.active,
  }));
}

// @unit layout.add-tab-to-tree Add a pane as the last tab of an existing pane's stack
// The new tab becomes the active one, unless `activate` is false. An unknown anchor is a no-op.
export function addTabToTree(
  root: LayoutNode,
  anchorPaneId: string,
  newPaneId: string,
  options: { activate?: boolean } = {},
): LayoutNode {
  return seatTabInTree(root, anchorPaneId, { pane: newPaneId }, options);
}

// @unit layout.add-tab-after-in-tree Add a pane as the tab right after an existing pane's tab
// The new tab becomes the active one, unless `activate` is false. An unknown anchor is a no-op.
export function addTabAfterInTree(
  root: LayoutNode,
  anchorPaneId: string,
  newPaneId: string,
  { activate = true }: { activate?: boolean } = {},
): LayoutNode {
  return mapStackOf(root, anchorPaneId, (stack) =>
    withTabBeside(stack, anchorPaneId, { pane: newPaneId }, true, { activate }),
  );
}

// @unit layout.moved-tab-of The tab a move carries: the pane's own tab, or the layout tab named when it holds the pane
// Null when no layout tab is named and the pane has no tab in the tree. Throws when the named
// layout tab does not hold the pane, so a mismatched pair moves nothing.
export function movedTabOf(
  root: LayoutNode,
  paneId: string,
  layoutTabId: string | undefined,
): Tab | null {
  if (layoutTabId === undefined) return findTabInTree(root, paneId);
  const tab = findTabInTree(root, layoutTabId);
  if (!tab || !("layout" in tab) || !hasPane(tab.layout, paneId)) {
    throw new PaneAdeError(`pane ${paneId} is not in layout tab ${layoutTabId}`);
  }
  return tab;
}

// @unit layout.outer-stack-pane-of-tree Find a pane of the outermost first stack: its active tab when that is a pane, else its first pane tab
// The walk goes down splits only, never into a layout tab, so a pane added beside the result
// is a tab of the stack the workspace opens with. A tree without such a pane has none.
export function outerStackPaneOfTree(root: LayoutNode | null): string | null {
  if (root === null) return null;
  if (root.type === "split") {
    for (const child of root.children) {
      const found = outerStackPaneOfTree(child);
      if (found !== null) return found;
    }
    return null;
  }
  const own = root.tabs.flatMap((tab) => ("pane" in tab ? [tab.pane] : []));
  return own.includes(root.active) ? root.active : (own[0] ?? null);
}

// @unit layout.activate-in-tree Make a pane the active tab of its stack, and of every layout tab around it
/** @public */
export function activateInTree(root: LayoutNode, paneId: string): LayoutNode {
  if (root.type === "split") {
    return { ...root, children: root.children.map((child) => activateInTree(child, paneId)) };
  }
  if (stackHas(root, paneId)) return { ...root, active: paneId };
  const nested = root.tabs.find((tab) => "layout" in tab && hasPane(tab.layout, paneId));
  if (!nested || !("layout" in nested)) return root;
  // @call layout.activate-in-tree Bring the layout tab around the pane forward too
  return mapLayoutTabs({ ...root, active: nested.id }, (layout) => activateInTree(layout, paneId));
}

// @unit layout.set-stack-header-in-tree Set or clear the header position override of a pane's stack
// A null header removes the override so the stack follows the
// configured default again.
/** @public */
export function setStackHeaderInTree(
  root: LayoutNode,
  paneId: string,
  header: StackHeader | null,
): LayoutNode {
  return mapStackOf(root, paneId, (stack) => {
    const { header: _previous, ...rest } = stack;
    return header === null ? rest : { ...rest, header };
  });
}

// @unit layout.shift-tab-in-tree Shift a tab one place within its stack's strip
// Stops at either end of the strip; the active tab is unchanged.
/** @public */
export function shiftTabInTree(root: LayoutNode, key: string, delta: 1 | -1): LayoutNode {
  return mapStackOf(root, key, (stack) => {
    const from = stack.tabs.findIndex((tab) => tabKey(tab) === key);
    const to = from + delta;
    if (to < 0 || to >= stack.tabs.length) return stack;
    const tabs = [...stack.tabs];
    const [moved] = tabs.splice(from, 1);
    if (moved) tabs.splice(to, 0, moved);
    return { ...stack, tabs };
  });
}

/** A change to a layout tree (or to a stack, which is a valid tree root). */
export type TreeEdit = (root: LayoutNode) => LayoutNode;

// @unit layout.apply-edit Apply an edit to a tree, or report that it changed nothing
// The one place that decides "did this edit do anything", for both the
// workspace layout and the dock.
export function applyEdit(root: LayoutNode, edit: TreeEdit): LayoutNode | null {
  const next = edit(root);
  return JSON.stringify(next) === JSON.stringify(root) ? null : next;
}

export const stackEdits = {
  activate:
    (paneId: string): TreeEdit =>
    (root) =>
      activateInTree(root, paneId),
  moveTab:
    (paneId: string, delta: 1 | -1): TreeEdit =>
    (root) =>
      shiftTabInTree(root, paneId, delta),
  setHeader:
    (paneId: string, header: StackHeader | null): TreeEdit =>
    (root) =>
      setStackHeaderInTree(root, paneId, header),
  renameTab:
    (paneId: string, title: string | undefined): TreeEdit =>
    (root) =>
      renameTabInTree(root, paneId, title),
  renameLayoutTab:
    (paneId: string, title: string | null): TreeEdit =>
    (root) =>
      renameLayoutTabInTree(root, paneId, title),
  unnest:
    (paneId: string): TreeEdit =>
    (root) =>
      unnestPaneInTree(root, paneId),
};

// The stack a split rides in as its one layout tab, which makes the split a tab group of its own
function wrapInGroup(split: LayoutNode): StackNode {
  return stackOfTab({ id: newId("tabs"), layout: split });
}

// @unit layout.normalize-layout-tree Validate and normalize the layout tree
// Recurses into layout tabs; depth counts splits and layout tabs together.
export function normalizeLayoutTree(root: LayoutNode, paneIds: Set<string>): LayoutNode {
  // @call core.assert-distinct-tab-keys Refuse a tab key held twice, layout tabs included
  assertDistinctTabKeys([root]);
  const walk = (node: LayoutNode, depth: number): LayoutNode => {
    if (depth > MAX_DEPTH) throw new PaneAdeError("layout tree is too deeply nested");
    if (node.type === "stack") {
      if (node.tabs.length === 0) {
        throw new PaneAdeError("layout stack must have tabs");
      }
      const tabs = node.tabs.map((tab): Tab => {
        if ("pane" in tab) {
          if (!paneIds.has(tab.pane)) {
            throw new PaneAdeError(`layout references unknown pane ${tab.pane}`);
          }
          return tab;
        }
        // @call layout.normalize-layout-tree Normalize the nested layout of a tab
        return settleTab({ ...tab, layout: walk(tab.layout, depth + 1) });
      });
      // NOTE: A layout tab that settled into a pane tab changes its key; the active tab follows it.
      const activeIndex = node.tabs.findIndex((tab) => tabKey(tab) === node.active);
      const settled = tabs[activeIndex];
      if (!settled) {
        throw new PaneAdeError("layout stack active tab must be one of its tabs");
      }
      return { ...node, tabs, active: tabKey(settled) };
    }
    if (node.dir !== "horizontal" && node.dir !== "vertical") {
      throw new PaneAdeError('layout split "dir" must be "horizontal" or "vertical"');
    }
    if (!Array.isArray(node.children) || node.children.length === 0) {
      throw new PaneAdeError("layout split must have children");
    }
    const [lone] = node.children;
    if (node.children.length === 1 && lone) return walk(lone, depth + 1);
    // Every split child is a stack: a split inside a split rides in a stack of its own as its one
    // layout tab, so it is a group with its own strip. The wrapper is walked like any layout tab.
    const children = node.children.map((child) =>
      walk(child.type === "split" ? wrapInGroup(child) : child, depth + 1),
    );
    return { type: "split", dir: node.dir, children };
  };
  return walk(root, 0);
}
