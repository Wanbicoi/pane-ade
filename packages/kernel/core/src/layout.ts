import { z } from "zod";
import { PaneAdeError } from "./errors.ts";

export type LayoutDir = "horizontal" | "vertical";

// @unit core.assert-layout-dir Refuse a split direction that is neither horizontal nor vertical
// Every split entry point checks the direction the same way, so the message stays one.
export function assertLayoutDir(dir: unknown): asserts dir is LayoutDir {
  if (dir !== "horizontal" && dir !== "vertical") {
    throw new PaneAdeError('layout split "dir" must be "horizontal" or "vertical"');
  }
}

export const STACK_HEADERS = ["top", "bottom", "left", "right"] as const;
export type StackHeader = (typeof STACK_HEADERS)[number];

const DEFAULT_STACK_HEADER: StackHeader = "top";
const DEFAULT_KEEP_MOUNTED = 5;
const DEFAULT_KEEP_MOUNTED_MINUTES = 10;

/**
 * One tab of a stack: a pane, or a nested layout (a split of stacks) shown as a single tab.
 * A tab's `title` is its own name; without one the tab is named by its pane, or by the panes it holds.
 */
/*
 * NOTE: A layout tab carries its own id, because it has no pane id to be known by.
 */
export type Tab =
  | { pane: string; title?: string }
  | { id: string; layout: LayoutNode; title?: string };

export type LayoutNode =
  | { type: "split"; dir: LayoutDir; children: LayoutNode[] }
  | { type: "stack"; tabs: Tab[]; active: string; header?: StackHeader };

export type StackNode = Extract<LayoutNode, { type: "stack" }>;

// @unit core.tab-key Name a tab: a pane tab by its pane id, a layout tab by its own id
export function tabKey(tab: Tab): string {
  return "pane" in tab ? tab.pane : tab.id;
}

// @unit core.tab-panes List the panes a tab holds, in reading order: a pane tab its pane, a layout tab every pane of its layout
export function tabPanes(tab: Tab): string[] {
  return "pane" in tab ? [tab.pane] : panesOf(tab.layout);
}

// @unit core.panes-of List every pane a layout holds, nested layout tabs included
// A stack is a valid root, so this also lists the panes of one stack.
export function panesOf(root: LayoutNode | null | undefined): string[] {
  return stacksOf(root).flatMap((stack) =>
    stack.tabs.flatMap((tab) => ("pane" in tab ? [tab.pane] : [])),
  );
}

// @unit core.stack-of Build the one-tab stack a lone pane sits in
export function stackOf(paneId: string): StackNode {
  return { type: "stack", tabs: [{ pane: paneId }], active: paneId };
}

// @unit core.stack-holding Find the innermost stack that holds a pane as one of its own tabs
export function stackHolding(
  root: LayoutNode | null | undefined,
  paneId: string,
): StackNode | null {
  return (
    stacksOf(root).find((stack) =>
      stack.tabs.some((tab) => "pane" in tab && tab.pane === paneId),
    ) ?? null
  );
}

type LayoutTab = Extract<Tab, { layout: LayoutNode }>;

// @unit core.layout-tab-holding Find the innermost layout tab around a pane
// Null when the pane sits in no layout tab.
export function layoutTabHolding(
  root: LayoutNode | null | undefined,
  paneId: string,
): LayoutTab | null {
  for (const stack of stacksOf(root)) {
    for (const tab of stack.tabs) {
      if ("layout" in tab && panesOf(tab.layout).includes(paneId)) {
        return layoutTabHolding(tab.layout, paneId) ?? tab;
      }
    }
  }
  return null;
}

// @unit core.steppable-stack Find the nearest stack around a pane that has a second tab to step to
// Starts at the stack holding the pane as a tab and walks out through the layout tabs around it, innermost first (`stacksOf` lists outer stacks first),
// so a pane in a split tab steps the strip that holds the split. `key` names the tab to step from:
// the pane's own tab, or the layout tab the walk came out of. Undefined when no stack has two tabs.
export function steppableStack(
  roots: ReadonlyArray<LayoutNode | null | undefined>,
  paneId: string,
): { stack: StackNode; key: string } | undefined {
  const stacks = roots.flatMap(stacksOf);
  let key = paneId;
  for (;;) {
    const stack = stacks.find((entry) => entry.tabs.some((tab) => tabKey(tab) === key));
    if (!stack) return undefined;
    if (stack.tabs.length >= 2) return { stack, key };
    const around = stacks
      .flatMap((entry) => entry.tabs)
      .findLast((tab) => "layout" in tab && stacksOf(tab.layout).includes(stack));
    if (!around) return undefined;
    key = tabKey(around);
  }
}

// @unit core.find-layout-tab Find the layout tab with this id in any of the roots
// Searches the roots in order, nested layout tabs included; undefined when none has it.
export function findLayoutTab(
  roots: ReadonlyArray<LayoutNode | null | undefined>,
  id: string,
): LayoutTab | undefined {
  for (const root of roots) {
    for (const stack of stacksOf(root)) {
      for (const tab of stack.tabs) {
        if ("layout" in tab && tab.id === id) return tab;
      }
    }
  }
  return undefined;
}

// @unit core.layout-tab-default-title Label a layout tab by the panes it holds, when it has no name of its own
export function layoutTabDefaultTitle(
  tab: LayoutTab,
  paneTitle: (paneId: string) => string,
): string {
  return panesOf(tab.layout).map(paneTitle).join(" | ");
}

// @unit core.is-pane-shown Tell whether a pane's tab is the active one in every stack around it
// A pane inside an inactive layout tab is not shown, though its own stack is active on it.
export function isPaneShown(root: LayoutNode | null | undefined, paneId: string): boolean {
  if (!root) return false;
  if (root.type === "split") return root.children.some((child) => isPaneShown(child, paneId));
  const active = root.tabs.find((tab) => tabKey(tab) === root.active);
  if (!active) return false;
  return "pane" in active ? active.pane === paneId : isPaneShown(active.layout, paneId);
}

export function stacksOf(root: LayoutNode | null | undefined): StackNode[] {
  if (!root) return [];
  if (root.type === "split") return root.children.flatMap(stacksOf);
  return [root, ...root.tabs.flatMap((tab) => ("layout" in tab ? stacksOf(tab.layout) : []))];
}

// @unit core.stack-with-tab-beside Insert a tab into a stack beside the tab another tab's key names, and activate it
// The stack keeps its header override. The input is not mutated. With `activate` false
// the stack keeps its active tab.
export function withTabBeside(
  stack: StackNode,
  targetKey: string,
  tab: Tab,
  after: boolean,
  { activate = true }: { activate?: boolean } = {},
): StackNode {
  const at = stack.tabs.findIndex((entry) => tabKey(entry) === targetKey) + (after ? 1 : 0);
  const tabs = [...stack.tabs];
  tabs.splice(at, 0, tab);
  return { ...stack, tabs, active: activate ? tabKey(tab) : stack.active };
}

// @unit core.stack-map-tabs Copy a stack with each tab replaced or dropped by a function
// Returns the stack itself when no tab changes and null when no tab is left.
// The active tab stays active under its new key when it is replaced (a layout
// tab settling into a pane tab); when it is dropped the first remaining tab
// becomes active.
export function mapTabs(stack: StackNode, change: (tab: Tab) => Tab | null): StackNode | null {
  const mapped = stack.tabs.map(change);
  const tabs = mapped.filter((tab): tab is Tab => tab !== null);
  const [first] = tabs;
  if (first === undefined) return null;
  if (tabs.length === stack.tabs.length && tabs.every((tab, i) => tab === stack.tabs[i])) {
    return stack;
  }
  const activeIndex = stack.tabs.findIndex((tab) => tabKey(tab) === stack.active);
  const kept = mapped[activeIndex];
  return { ...stack, tabs, active: tabKey(kept ?? first) };
}

// @unit core.pane-of-tab Name the pane a tab shows: its pane, or the pane shown inside a layout tab
// A layout tab descends its first stack's active tab, so activating it reaches the
// pane it last showed. Undefined for a layout holding no pane.
export function paneOfTab(tab: Tab): string | undefined {
  if ("pane" in tab) return tab.pane;
  const [stack] = stacksOf(tab.layout);
  const shown = stack?.tabs.find((entry) => tabKey(entry) === stack.active) ?? stack?.tabs[0];
  return shown && paneOfTab(shown);
}

export const stackConfigSchema = z
  .strictObject(
    {
      header: z
        .enum(STACK_HEADERS, { error: `must be one of ${STACK_HEADERS.join(", ")}` })
        .default(DEFAULT_STACK_HEADER)
        .meta({ description: "The edge of a stack where its tab strip sits." }),
      showSingleTab: z.boolean({ error: "must be true or false" }).default(false).meta({
        description:
          "Show the tab strip on a group of one tab too, when the group sits beside others in a split or is the group around a split layout. Without it a one-tab group has no strip; a group of several tabs always has one, and a lone pane with nothing beside it never does. The stack.toggleSingleTab command flips it until reload.",
      }),
      keepMounted: z
        .number({ error: "must be a whole number" })
        .int({ error: "must be a whole number" })
        .min(0, { error: "must be 0 or more" })
        .max(20, { error: "must be 20 or less" })
        .default(DEFAULT_KEEP_MOUNTED)
        .meta({
          description:
            "How many tabs you have left stay mounted, across every stack, so switching back is instant. The least recently shown is unmounted first. 0 unmounts each tab when you leave it.",
        }),
      keepMountedMinutes: z
        .number({ error: "must be a number" })
        .min(0, { error: "must be 0 or more" })
        .default(DEFAULT_KEEP_MOUNTED_MINUTES)
        .meta({
          description:
            "Minutes a kept tab stays mounted after you last showed it, then unmounts. 0 never times out.",
        }),
    },
    { error: "must be an object" },
  )
  .meta({ description: "Defaults for every stack, the tabbed areas panes sit in." });

const PANE_BUTTON_MODES = ["always-visible", "collapsed"] as const;

export const paneHeaderConfigSchema = z
  .strictObject(
    {
      chromeButtons: z
        .enum(PANE_BUTTON_MODES, { error: `must be one of ${PANE_BUTTON_MODES.join(", ")}` })
        .default("always-visible")
        .meta({
          description:
            "Where the pane chrome buttons (duplicate, split down, split right, maximize, close) sit: `always-visible` shows them inline, `collapsed` puts them behind a `...` menu.",
        }),
      paneButtons: z
        .enum(PANE_BUTTON_MODES, { error: `must be one of ${PANE_BUTTON_MODES.join(", ")}` })
        .default("always-visible")
        .meta({
          description:
            "Where a pane's own action buttons sit: `always-visible` shows them inline, `collapsed` puts them behind the `...` menu.",
        }),
    },
    { error: "must be an object" },
  )
  .meta({ description: "How a pane header shows its buttons: inline, or behind a `...` menu." });

const layoutStackSectionSchema = z.object({
  stack: stackConfigSchema.optional(),
  paneHeader: paneHeaderConfigSchema.optional(),
});

// @unit core.read-pane-header-config Read how a pane header shows its buttons from the `layout` section
export function readPaneHeaderConfig(
  sections: Record<string, unknown> | undefined,
): z.output<typeof paneHeaderConfigSchema> {
  const parsed = layoutStackSectionSchema.safeParse(sections?.layout);
  return parsed.success && parsed.data.paneHeader !== undefined
    ? parsed.data.paneHeader
    : paneHeaderConfigSchema.parse({});
}

function readStackConfig(
  sections: Record<string, unknown> | undefined,
): z.output<typeof stackConfigSchema> | undefined {
  const parsed = layoutStackSectionSchema.safeParse(sections?.layout);
  return parsed.success ? parsed.data.stack : undefined;
}

// @unit core.read-stack-header-default Read the default stack header position from the `layout` section
export function readStackHeaderDefault(sections: Record<string, unknown> | undefined): StackHeader {
  return readStackConfig(sections)?.header ?? DEFAULT_STACK_HEADER;
}

// @unit core.read-show-single-tab Read whether one-pane stacks show their tab strip from the `layout` section
export function readShowSingleTab(sections: Record<string, unknown> | undefined): boolean {
  return readStackConfig(sections)?.showSingleTab ?? false;
}

// @unit core.read-keep-mounted Read how many left tabs stay mounted from the `layout` section
export function readKeepMounted(sections: Record<string, unknown> | undefined): number {
  return readStackConfig(sections)?.keepMounted ?? DEFAULT_KEEP_MOUNTED;
}

// @unit core.read-keep-mounted-minutes Read how long a kept tab stays mounted from the `layout` section
export function readKeepMountedMinutes(sections: Record<string, unknown> | undefined): number {
  return readStackConfig(sections)?.keepMountedMinutes ?? DEFAULT_KEEP_MOUNTED_MINUTES;
}

/**
 * Where a dragged pane lands relative to a target pane: beside it, or as a tab of
 * the target's stack: `center` and `tab-after` land just after the target's tab, `tab-before` just before;
 * or nested with it: `nest` turns the target's tab into a nested layout holding both panes.
 * `left`, `right`, `top` and `bottom` split the target's stack (a new stack beside it); the `in-`
 * zones split inside the target's tab instead, when its stack has other tabs.
 */
export const PANE_DROP_ZONES = [
  "left",
  "right",
  "top",
  "bottom",
  "center",
  "tab-before",
  "tab-after",
  "nest",
  "in-left",
  "in-right",
  "in-top",
  "in-bottom",
  "in-center",
] as const;

export type PaneDropZone = (typeof PANE_DROP_ZONES)[number];
