import type { BarConfig, BarEntry, BarMenuEntry, BarMenuItem } from "@pane-ade/core";
import type { CommandBarPlacement, CommandMeta } from "@pane-ade/sdk";
import type { BarWidget } from "@pane-ade/sdk/client";

interface Placed {
  command: CommandMeta;
  bar: CommandBarPlacement;
}

/**
 * The menus the bar owns. A command joins one by naming its id in its
 * placement; the bar keeps the structure (icon, order, label) here.
 */
const BAR_MENUS: readonly { id: string; order: number; icon: string; label?: string }[] = [
  { id: "new-pane", order: 50, icon: "plus" },
];

const MENU_IDS = new Set(BAR_MENUS.map((menu) => menu.id));

type BarRegions = Pick<BarConfig, "left" | "center" | "right">;

export interface ResolvedBar {
  left: BarEntry[];
  center: BarEntry[];
  right: BarEntry[];
}

interface OrderedEntry {
  order: number;
  entry: BarEntry;
}

function byOrder(a: OrderedEntry, b: OrderedEntry): number {
  return a.order - b.order;
}

/** Which bar a placement belongs to: the desktop bar's, or the mobile view's. */
type BarView = "desktop" | "mobile";

function placed(commands: readonly CommandMeta[], view: BarView): Placed[] {
  return commands.flatMap((command) =>
    [command.bar ?? []]
      .flat()
      .filter((bar) => (bar.view ?? "desktop") === view)
      .map((bar) => ({ command, bar })),
  );
}

function button(item: Placed): BarEntry {
  return { command: item.command.id, label: item.bar.label, icon: item.bar.icon };
}

function menuItem(item: Placed): BarMenuItem {
  return {
    command: item.command.id,
    label: item.bar.label ?? item.command.title,
    icon: item.bar.icon,
    separatorBefore: item.bar.separatorBefore ?? false,
  };
}

function menuEntry(menu: (typeof BAR_MENUS)[number], items: readonly Placed[]): BarMenuEntry {
  return {
    menu: items.map(menuItem),
    label: menu.label,
    icon: menu.icon,
  };
}

type WidgetPlacement = Pick<BarWidget, "side" | "order" | "mobile">;

interface RegionPlacement {
  side: CommandBarPlacement["side"];
  order?: number;
}

/** Where each widget sits in the bar of a view; a widget with no placement there is left out. */
function widgetsOf(
  widgets: Readonly<Record<string, WidgetPlacement>>,
  view: BarView,
): Record<string, RegionPlacement> {
  const out: Record<string, RegionPlacement> = {};
  for (const [widget, placement] of Object.entries(widgets)) {
    const here =
      view === "mobile"
        ? placement.mobile
        : placement.side && { side: placement.side, order: placement.order };
    if (here) out[widget] = here;
  }
  return out;
}

function defaultRegion(
  side: CommandBarPlacement["side"],
  items: readonly Placed[],
  widgets: Readonly<Record<string, RegionPlacement>>,
): BarEntry[] {
  const ordered: OrderedEntry[] = [];
  for (const [widget, placement] of Object.entries(widgets)) {
    if (placement.side === side) ordered.push({ order: placement.order ?? 0, entry: { widget } });
  }
  for (const item of items) {
    if (item.bar.side !== side) continue;
    const inMenu = item.bar.menu !== undefined && MENU_IDS.has(item.bar.menu);
    if (inMenu) continue;
    ordered.push({ order: item.bar.order ?? 0, entry: button(item) });
  }
  if (side === "right") {
    for (const menu of BAR_MENUS) {
      const members = items.filter((item) => item.bar.menu === menu.id);
      if (members.length === 0) continue;
      const sorted = [...members].sort((a, b) => (a.bar.order ?? 0) - (b.bar.order ?? 0));
      ordered.push({ order: menu.order, entry: menuEntry(menu, sorted) });
    }
  }
  return ordered.sort(byOrder).map((item) => item.entry);
}

interface ComposeInput {
  /** The regions the config gives; one left out is composed. */
  regions: BarRegions;
  commands: readonly CommandMeta[];
  widgets: Readonly<Record<string, WidgetPlacement>>;
  view: BarView;
}

function compose({ regions, commands, widgets, view }: ComposeInput): ResolvedBar {
  const items = placed(commands, view);
  const here = widgetsOf(widgets, view);
  return {
    left: regions.left ?? defaultRegion("left", items, here),
    center: regions.center ?? defaultRegion("center", items, here),
    right: regions.right ?? defaultRegion("right", items, here),
  };
}

// @unit client.bar-default-entries Compose the default bar from the command registry
// A command that publishes a `bar` placement, and a widget a pane contributes,
// appear in the default bar for their side, sorted by `order`. The bar owns the menus: a command that
// names one is listed inside it. A region the config gives is used as is, so
// a user config replaces the defaults for that region. Composing from the
// runtime registry is what makes a removed pane remove its button.
export function composeDefaultBar(
  config: BarConfig,
  commands: readonly CommandMeta[],
  widgets: Readonly<Record<string, WidgetPlacement>> = {},
): ResolvedBar {
  return compose({ regions: config, commands, widgets, view: "desktop" });
}

// @unit client.bar-mobile-entries Compose the mobile view's bar from the command registry
// The same three regions as the desktop bar, filled from the placements and widget
// placements that name the mobile view, and replaced per region by the config's `mobile`.
export function composeMobileBar(
  config: BarConfig,
  commands: readonly CommandMeta[],
  widgets: Readonly<Record<string, WidgetPlacement>> = {},
): ResolvedBar {
  return compose({ regions: config.mobile ?? {}, commands, widgets, view: "mobile" });
}
