import {
  clampDockSize,
  type DockConfig,
  type DockSeed,
  type DockSeedNode,
  type DockSide,
  type DockSurface,
  type DockTabSeed,
  dockSurfaceId,
  dockSurfacesOf,
  emptyDockSurfaces,
  isDockSeed,
  isPaneTypeIn,
  type LayoutDir,
  type LayoutNode,
  newId,
  type PaneRegistry,
  panesOf,
  stackOf,
  stacksOf,
  type Tab,
  tabKey,
} from "@pane-ade/core";
import { createLogger } from "@pane-ade/core/logger";
import type { PaneAdeDatabase, PaneAdeExecutor, WorkspaceOperation } from "@pane-ade/db";
import type { LayoutService } from "./index.ts";
import { pruneMobileViewsToPanesIn } from "./mobile-views.ts";
import type { WorkspaceOperations } from "./operations.ts";
import { DOCK_SCOPES, type SurfaceService } from "./surface.ts";
import { orphanPanesIn } from "./surface-nodes.ts";

const log = createLogger("layout");

type SeedAdoption = "off" | "any" | { workspaceId: string };

interface SeedOptions {
  /** Called for every seed entry whose pane type is not registered. */
  onSkip?: (type: string) => void;
  /**
   * Whether a seed entry without its own config may take an existing tiled pane
   * of its type: `"off"` (the default) never adopts, `"any"` takes one from any
   * workspace, and `{ workspaceId }` prefers that workspace.
   */
  adopt?: SeedAdoption;
}

// @unit layout.dock-adoption-preference Map the adoption option to the workspace a lookup prefers
// Returns `undefined` when adoption is off, `null` to accept a pane
// from any workspace, or the workspace id to prefer.
function adoptionPreference(adopt: SeedAdoption | undefined): string | null | undefined {
  if (adopt === undefined || adopt === "off") return undefined;
  return adopt === "any" ? null : adopt.workspaceId;
}

// Join built children into one split; same-direction children merge into it, and
// a lone child stands for the split.
function joinSplit(dir: LayoutDir, children: LayoutNode[]): LayoutNode | null {
  const flat = children.flatMap((child) =>
    child.type === "split" && child.dir === dir ? child.children : [child],
  );
  const [only] = flat;
  if (flat.length <= 1) return only ?? null;
  return { type: "split", dir, children: flat };
}

// Every single-pane seed of a side, in reading order.
function seedLeaves(panes: readonly DockSeedNode[]): DockSeed[] {
  return panes.flatMap((node) => {
    if (isDockSeed(node)) return [node];
    return seedLeaves("tabs" in node ? node.tabs : node.panes);
  });
}

// Give one stack of a side's tree a new tab list, keeping its active tab
function withFirstStackTabs(root: LayoutNode, orphans: Tab[]): LayoutNode {
  const [first] = stacksOf(root);
  if (!first) return root;
  const widen = (node: LayoutNode): LayoutNode => {
    if (node === first) return { ...first, tabs: [...first.tabs, ...orphans] };
    if (node.type === "stack") return node;
    return { ...node, children: node.children.map(widen) };
  };
  return widen(root);
}

interface Repair {
  surface: DockSurface;
  root: LayoutNode | null;
}

/*
 * Owns what is particular to the dock: seeding its sides from config, resetting them, the size and
 * fold of each side, and repairing a side whose tree and panes disagree. A side is a surface like a
 * workspace's, so everything else (split, tab, move, close) goes through the `SurfaceService`. Config
 * seeds the sides once, then the stored surfaces are the truth.
 *
 * An operation that touches the dock as a whole holds the lock of every side.
 */
export class DockService {
  constructor(
    private readonly db: PaneAdeDatabase,
    private readonly layout: LayoutService,
    private readonly surfaces: SurfaceService,
    private readonly registry: PaneRegistry,
    private readonly operations: WorkspaceOperations,
  ) {}

  // @unit layout.dock-run Run one dock operation in its one transaction
  private run<T>(task: (op: WorkspaceOperation, ex: PaneAdeExecutor) => Promise<T>): Promise<T> {
    return this.operations.run(DOCK_SCOPES, (op) => op.transaction((trx) => task(op, trx)));
  }

  // The dock's sides in priority order; a side whose tree cannot be read is logged and left
  // alone, and `dock.reset` is its recovery
  private async sidesIn(ex: PaneAdeExecutor): Promise<DockSurface[]> {
    const reads = await this.surfaces.readAllIn(ex);
    for (const read of reads) {
      if (read.error !== undefined && read.surface.kind === "dock") log.error(read.error);
    }
    return dockSurfacesOf(
      reads.filter((read) => read.error === undefined).map((read) => read.surface),
    );
  }

  // @unit layout.dock-repairs Find the sides that hold a pane no tab shows
  // A dock pane that sits in no tree is adopted by the first stack of the side it names (a stack
  // of its own on an empty side), so no pane is ever hidden.
  private async repairsIn(ex: PaneAdeExecutor): Promise<Repair[]> {
    const sides = await this.sidesIn(ex);
    // @call layout.orphan-panes Find the panes of the sides that no tab holds
    const orphans = await orphanPanesIn(
      ex,
      sides.map((side) => side.id),
    );
    const repairs: Repair[] = [];
    for (const surface of sides) {
      const tabs = orphans
        .filter((pane) => pane.surfaceId === surface.id)
        .map((pane): Tab => ({ pane: pane.id }));
      const [first] = tabs;
      if (first === undefined) continue;
      const root: LayoutNode =
        surface.root && stacksOf(surface.root).length > 0
          ? withFirstStackTabs(surface.root, tabs)
          : { type: "stack", tabs, active: tabKey(first) };
      repairs.push({ surface, root });
    }
    return repairs;
  }

  // @unit layout.dock-heal Give the dock panes no tab shows a tab, saving the repair under the lock
  async heal(): Promise<void> {
    // @call layout.dock-repairs Look for repairs without the lock
    if ((await this.repairsIn(this.db)).length === 0) return;
    await this.run((op, ex) => this.healIn(op, ex));
  }

  // @unit layout.dock-heal-in Save the repairs the dock still needs, in the caller's transaction
  private async healIn(op: WorkspaceOperation, ex: PaneAdeExecutor): Promise<void> {
    // @call layout.dock-repairs Read the repairs again in the transaction
    for (const repair of await this.repairsIn(ex)) {
      // @call layout.surface-write-root Save the repaired tree
      await this.surfaces.writeRootIn(op, ex, repair.surface.id, repair.root);
    }
  }

  // @unit layout.dock-seed Create the dock from config the first time
  // Returns false when the dock already has its sides. Pane types that are
  // not registered are skipped, and reported to `onSkip`, so a stale config
  // cannot block startup. With `adopt` set to `"any"` or `{ workspaceId }`,
  // a seed entry without its own config takes an existing tiled pane of its
  // type instead of creating one, the way an older layout adopted panes by
  // type; reset never adopts.
  async seed(config: DockConfig, options: SeedOptions = {}): Promise<boolean> {
    // NOTE: Adoption can reach another workspace, so lock the scopes it may touch.
    const adopted = await this.adoptionScopes(config, options);
    return this.operations.run([...DOCK_SCOPES, ...adopted], (op) =>
      op.transaction((trx) => this.seedIn(op, trx, config, options)),
    );
  }

  // @unit layout.dock-adoption-scopes Surfaces a seed may adopt panes from
  private async adoptionScopes(config: DockConfig, options: SeedOptions): Promise<string[]> {
    // @call layout.dock-adoption-preference Resolve the workspace to prefer
    const preferred = adoptionPreference(options.adopt);
    if (preferred === undefined) return [];
    const scopes = new Set<string>();
    for (const entry of config) {
      for (const seed of seedLeaves(entry.panes)) {
        if (seed.config !== undefined) continue;
        // @call layout.find-tiled-pane-of-type Look for a pane to take
        const found = await this.layout.findTiledPaneOfType(seed.type, preferred);
        if (found) scopes.add(found.surfaceId);
      }
    }
    return [...scopes];
  }

  // @unit layout.dock-seed-in Create the dock from config in the caller's transaction
  private async seedIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    config: DockConfig,
    options: SeedOptions = {},
  ): Promise<boolean> {
    // The rows decide, not the readable sides: a side whose tree cannot be read still exists, and
    // only `reset` replaces it.
    const stored = await this.surfaces.readAllIn(ex);
    if (stored.some((read) => read.surface.kind === "dock")) return false;
    // @call layout.surface-create-dock Create one surface per side
    await this.surfaces.createDockSurfacesIn(
      ex,
      emptyDockSurfaces(config.map((entry) => entry.side)),
    );
    for (const entry of config) {
      const side = entry.side;
      // A side without `split` holds its panes as tabs of one stack.
      // Sides seed one after another: every pane is created inside the caller's one transaction.
      // @call layout.dock-seed-node Create the side's panes and arrange them
      // @call layout.dock-seed-tabs Or create them as the tabs of one stack
      const root =
        entry.split !== undefined
          ? await this.seedNodeIn(op, ex, side, { split: entry.split, panes: entry.panes }, options)
          : await this.seedTabsIn(op, ex, side, entry.panes.filter(isDockSeed), options);
      // @call layout.surface-write-root Arrange the side's panes as the config says
      await this.surfaces.writeRootIn(op, ex, dockSurfaceId(side), root);
    }
    for (const surfaceId of DOCK_SCOPES) this.surfaces.notifyAfter(op, surfaceId);
    return true;
  }

  // @unit layout.dock-seed-node Create the panes of a seed node and arrange them as a layout tree
  // A pane becomes a one-tab stack, a tabs group one stack, and a split group a
  // split of its children. Unregistered pane types are skipped, and a group left
  // empty disappears.
  private async seedNodeIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    side: DockSide,
    node: DockSeedNode,
    options: SeedOptions,
  ): Promise<LayoutNode | null> {
    if (isDockSeed(node)) {
      // @call layout.dock-seed-pane Create or adopt the pane
      const paneId = await this.seedPaneIn(op, ex, side, node, options);
      return paneId === null ? null : stackOf(paneId);
    }
    // @call layout.dock-seed-tabs Create the tabs group's panes
    if ("tabs" in node) return this.seedTabsIn(op, ex, side, node.tabs, options);
    const children: LayoutNode[] = [];
    // NOTE: Sequential: children are created in config order inside the caller's one
    // transaction, so split and tab order follows how the config reads.
    for (const child of node.panes) {
      // @call layout.dock-seed-node Build the child group
      const built = await this.seedNodeIn(op, ex, side, child, options);
      if (built) children.push(built);
    }
    return joinSplit(node.split, children);
  }

  // @unit layout.dock-seed-tabs Create seed tabs as the tabs of one stack
  // A pane seed is a pane tab; a split group is a layout tab holding that split. A group
  // that built down to one lone pane is just that pane's tab.
  private async seedTabsIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    side: DockSide,
    seeds: readonly DockTabSeed[],
    options: SeedOptions,
  ): Promise<LayoutNode | null> {
    const tabs: Tab[] = [];
    // NOTE: Sequential, in config order: tab order follows the config and every pane is
    // created inside the caller's one transaction.
    for (const seed of seeds) {
      if (isDockSeed(seed)) {
        // @call layout.dock-seed-pane Create or adopt the pane
        const paneId = await this.seedPaneIn(op, ex, side, seed, options);
        if (paneId !== null) tabs.push({ pane: paneId });
        continue;
      }
      // @call layout.dock-seed-node Build the group shown as one tab
      const layout = await this.seedNodeIn(op, ex, side, seed, options);
      if (!layout) continue;
      const [only] = layout.type === "stack" ? layout.tabs : [];
      if (layout.type === "stack" && layout.tabs.length === 1 && only) tabs.push(only);
      else tabs.push({ id: newId("tabs"), layout });
    }
    const [first] = tabs;
    return first === undefined ? null : { type: "stack", tabs, active: tabKey(first) };
  }

  // @unit layout.dock-seed-pane Create one seeded pane, or adopt an existing one
  // Returns the pane's id, or null when its type is not registered.
  private async seedPaneIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    side: DockSide,
    seed: DockSeed,
    options: SeedOptions,
  ): Promise<string | null> {
    if (!isPaneTypeIn(this.registry, seed.type)) {
      options.onSkip?.(seed.type);
      return null;
    }
    // @call layout.dock-adopt-pane Take an existing pane of the type, when adopting
    const adopted = await this.adoptPaneIn(op, ex, side, seed, options);
    if (adopted) return adopted;
    // @call layout.create-pane-row-in Create the seeded pane; the seed writes the side's whole tree
    const { pane } = await this.layout.createPaneRowIn(op, ex, {
      surfaceId: dockSurfaceId(side),
      type: seed.type,
      config: seed.config,
    });
    return pane.id;
  }

  // @unit layout.dock-adopt-pane Move an existing tiled pane of a seed's type onto a dock side
  // Only when adoption is on and the seed carries no config of its own.
  // Returns the adopted pane's id, or null when nothing was adopted. A pane
  // whose surface the operation does not hold, or that has no tab to move, is left alone, so the
  // seed creates a fresh pane instead.
  private async adoptPaneIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    side: DockSide,
    seed: DockSeed,
    options: SeedOptions,
  ): Promise<string | null> {
    // @call layout.dock-adoption-preference Resolve the workspace to prefer
    const preferred = adoptionPreference(options.adopt);
    if (preferred === undefined || seed.config !== undefined) return null;
    // @call layout.find-tiled-pane-of-type-in Look for a pane to take
    const found = await this.layout.findTiledPaneOfTypeIn(ex, seed.type, preferred);
    if (!found || !op.scopes.includes(found.surfaceId)) return null;
    // @call layout.surface-move-pane Hand it, tab and row, to the side
    const moved = await this.surfaces.movePaneIn(op, ex, found.id, {
      surfaceId: dockSurfaceId(side),
    });
    return moved ? found.id : null;
  }

  // @unit layout.dock-reset Close the dock's panes and seed it again from config
  // The caller supplies how a pane is cleaned up, so pane cleanup
  // hooks still run; the reset itself deletes the panes and the sides. Hooks
  // run under the lock and before the transaction, so no process work holds
  // one open. The sides, the pane rows and the new seed commit together.
  async reset(config: DockConfig, closePane: (paneId: string) => Promise<void>): Promise<void> {
    await this.operations.run(DOCK_SCOPES, async (op) => {
      for (const surfaceId of DOCK_SCOPES) {
        // @call layout.list-panes List the side's panes
        for (const pane of await this.layout.listPanes(surfaceId)) await closePane(pane.id);
      }
      await op.transaction((trx) => this.resetIn(op, trx, config));
    });
  }

  // @unit layout.dock-reset-in Delete the sides, with their panes and rows, then seed again, in one transaction
  private async resetIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    config: DockConfig,
  ): Promise<void> {
    await ex
      .deleteFrom("surfaces")
      .where("id", "in", [...DOCK_SCOPES])
      .execute();
    // @call layout.dock-seed-in Seed again from config
    await this.seedIn(op, ex, config);
    // @call layout.prune-mobile-views-to-panes Forget the deleted panes in every phone's history
    for (const workspaceId of await pruneMobileViewsToPanesIn(ex)) {
      this.surfaces.notifyAfter(op, workspaceId);
    }
  }

  // @unit layout.dock-set-size Store the pixel size of a dock side
  // The size is clamped. Returns false when the side is unknown or
  // already has that size.
  async setSize(side: DockSide, size: number): Promise<boolean> {
    const clamped = clampDockSize(size);
    return this.run(async (op, ex) => {
      await this.healIn(op, ex);
      // @call layout.surface-update-dock Store the size
      return this.surfaces.updateDockIn(op, ex, dockSurfaceId(side), (surface) =>
        surface.size === clamped ? null : { ...surface, size: clamped },
      );
    });
  }

  // @unit layout.dock-set-collapsed Collapse or expand one dock side
  // Only a side that holds a pane and no fixed-size pane can be
  // collapsed, so the controls that bring it back never disappear.
  async setCollapsed(side: DockSide, collapsed: boolean): Promise<boolean> {
    return this.run(async (op, ex) => {
      await this.healIn(op, ex);
      // @call layout.dock-collapsible-sides Find the sides that can fold
      const collapsible = await this.collapsibleSidesIn(ex);
      const id = dockSurfaceId(side);
      if (!collapsible.has(id)) return false;
      // @call layout.surface-update-dock Fold or unfold the side
      return this.surfaces.updateDockIn(op, ex, id, (surface) =>
        Boolean(surface.collapsed) === collapsed ? null : withFold(surface, collapsed),
      );
    });
  }

  // @unit layout.dock-toggle-collapse Collapse every collapsible side, or expand them all again
  // When any collapsible side is open they all collapse; when all are
  // already collapsed they all expand. Returns false when nothing changes.
  async toggleCollapse(): Promise<boolean> {
    return this.run(async (op, ex) => {
      await this.healIn(op, ex);
      // @call layout.dock-collapsible-sides Find the sides that can fold
      const collapsible = await this.collapsibleSidesIn(ex);
      if (collapsible.size === 0) return false;
      const sides = (await this.sidesIn(ex)).filter((surface) => collapsible.has(surface.id));
      const anyOpen = sides.some((surface) => !surface.collapsed);
      let changed = false;
      for (const surface of sides) {
        // @call layout.surface-update-dock Fold or unfold the side
        const done = await this.surfaces.updateDockIn(op, ex, surface.id, (current) =>
          Boolean(current.collapsed) === anyOpen ? null : withFold(current, anyOpen),
        );
        changed = changed || done;
      }
      return changed;
    });
  }

  // @unit layout.dock-collapsible-sides List the sides that may be collapsed
  private async collapsibleSidesIn(ex: PaneAdeExecutor): Promise<Set<string>> {
    const sides = new Set<string>();
    for (const surface of await this.sidesIn(ex)) {
      if (!surface.root) continue;
      // @call layout.list-panes List the side's panes
      const types = new Map(
        (await this.layout.listPanesIn(ex, surface.id)).map((pane) => [pane.id, pane.type]),
      );
      // NOTE: Only a lone stack can be fixed-size; a split side always collapses.
      const fixed =
        surface.root.type === "stack" &&
        panesOf(surface.root).some(
          (paneId) => this.registry[types.get(paneId) ?? ""]?.traits?.fixedSize === "fit",
        );
      if (!fixed) sides.add(surface.id);
    }
    return sides;
  }
}

// A side folded, or expanded again: an expanded side stores no flag at all
function withFold(surface: DockSurface, collapsed: boolean): DockSurface {
  const { collapsed: _folded, ...rest } = surface;
  return collapsed ? { ...rest, collapsed: true } : rest;
}
