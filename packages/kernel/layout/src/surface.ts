import {
  assertLayoutDir,
  clampFloatGeometry,
  DOCK_SIDES,
  type DockSurface,
  dockSurfaceId,
  type FloatGeometry,
  type FloatSurface,
  floatSurfacesOf,
  isDockSurface,
  isFloatSurface,
  isPaneTypeIn,
  type LayoutDir,
  type LayoutNode,
  nextFloatGeometry,
  nextFloatZ,
  type Pane,
  PaneAdeError,
  type PaneDropZone,
  type PaneRegistry,
  panesOf,
  parsePaneConfigWith,
  type StackHeader,
  type StackNode,
  type Surface,
  stackHolding,
  stackOf,
  type Tab,
  tabKey,
  tabPanes,
} from "@pane-ade/core";
import { layoutNodeSchema } from "@pane-ade/core/schema";
import type { PaneAdeDatabase, PaneAdeExecutor, WorkspaceOperation } from "@pane-ade/db";
import { pruneMobileViewsIn } from "./mobile-views.ts";
import { getPaneRowIn, insertPaneRowIn, listPaneRowsIn } from "./pane-rows.ts";
import { assembleTree, orphanPanesIn, replaceTreeIn, type StoredNode } from "./surface-nodes.ts";
import {
  addTabAfterInTree,
  addTabToTree,
  appendStackToTree,
  appendTabToTree,
  applyEdit,
  carriedStack,
  findTabInTree,
  liftCarried,
  movedTabOf,
  moveTabInTree,
  nestSplitInTree,
  normalizeLayoutTree,
  outerStackPaneOfTree,
  placeInTree,
  seatStackInTree,
  splitBesideInTree,
  stackEdits,
  type TreeEdit,
} from "./tree.ts";

export type DuplicateInput = {
  type?: string;
  config?: unknown;
  /** `false` leaves the stack showing its current tab. Only an add-tab honors it. */
  activate?: boolean;
};

/**
 * Options of a move. `layoutTabId` names the layout tab that moves as a whole; the moved
 * pane is then any pane inside it. Without it the pane's own tab moves. `wholeStack` moves every tab of
 * the stack holding that tab, so a tab group keeps its strip. `targetTabId` names the
 * layout tab a drop lands beside or in, when the target is one; `targetId` is then its first pane.
 */
export type MoveOptions = {
  activate?: boolean;
  layoutTabId?: string;
  targetTabId?: string;
  wholeStack?: boolean;
  /** An edge zone lands around the whole tree of the target's surface. */
  surfaceEdge?: boolean;
};

/** Where a move lands: beside a pane on whatever surface holds it, or on a surface as a whole. */
export type MoveTarget = { surfaceId: string } | { targetId: string; zone: PaneDropZone };

/** One surface as stored; `error` says why its tree could not be read, and the tree is then null. */
interface SurfaceRead {
  surface: Surface;
  error?: string;
}

/** The scope locks of every dock side; an operation on the dock as a whole holds all of them. */
export const DOCK_SCOPES: readonly string[] = DOCK_SIDES.map(dockSurfaceId);

/**
 * The lock every operation that reads other floats' stacking order holds: creating a float and
 * raising one. Without it two of them could each compute the same `max z + 1`.
 */
export const FLOAT_ORDER_SCOPE = "float-order";

interface StoredSurface {
  id: string;
  kind: string;
  side: string | null;
  size: number | null;
  collapsed: number | null;
  ord: number | null;
  dx: number | null;
  dy: number | null;
  width: number | null;
  height: number | null;
  z: number | null;
  /** Why the stored tree could not be converted by the upgrade; null for a readable surface. */
  layout_error: string | null;
}

// Build the domain surface of a stored row around its parsed tree
function surfaceOf(row: StoredSurface, root: LayoutNode | null): Surface {
  if (row.kind === "workspace") return { id: row.id, kind: "workspace", root };
  if (row.kind === "float") {
    // A row with no geometry is read at the default one; `readRow` reports it as unreadable.
    const geometry = clampFloatGeometry({
      dx: row.dx ?? Number.NaN,
      dy: row.dy ?? Number.NaN,
      width: row.width ?? Number.NaN,
      height: row.height ?? Number.NaN,
    });
    return { id: row.id, kind: "float", root, ...geometry, z: row.z ?? 0 };
  }
  const side = DOCK_SIDES.find((candidate) => candidate === row.side);
  if (row.kind !== "dock" || side === undefined || row.ord === null) {
    throw new PaneAdeError(`surface ${row.id} is not a workspace, a float or a dock side`);
  }
  return {
    id: row.id,
    kind: "dock",
    side,
    order: row.ord,
    root,
    ...(row.size === null ? {} : { size: row.size }),
    ...(row.collapsed === 1 ? { collapsed: true as const } : {}),
  };
}

// What a reset of an unreadable tree is called to the user
function resetLabel(kind: string): string {
  if (kind === "dock") return "dock";
  return kind === "float" ? "floating window with the floating.closeAll command" : "layout";
}

// The error of a tree that cannot be read: it names the surface and the recovery
function unreadable(row: StoredSurface, reason: string): string {
  return `layout of surface ${row.id} is unreadable: ${reason}; reset the ${resetLabel(row.kind)} to recover`;
}

// @unit layout.assert-operation-scope Refuse a write from an operation that does not hold the surface's lock
// Every write to a surface, its tree or its panes asks for its lock, so no path skips it.
// A move touches two surfaces; requiring both locks closes the unlocked path by construction.
export function assertOperationScope(op: WorkspaceOperation, scope: string): void {
  if (!op.scopes.includes(scope)) {
    throw new PaneAdeError(
      `workspace operation does not hold scope "${scope}" (holds: ${op.scopes.join(", ")})`,
    );
  }
}

// @unit layout.copied-config Let the pane type choose what a copy of its config keeps
function copiedConfig(registry: PaneRegistry, source: Pane<string, unknown>): unknown {
  const definition = registry[source.type];
  return definition?.duplicateConfig?.(source.config) ?? source.config;
}

// @unit layout.validate-pane-type Validate a pane type at a service boundary
export function validatePaneType(registry: PaneRegistry, value: unknown): string {
  if (!isPaneTypeIn(registry, value)) throw new PaneAdeError(`unknown pane type: ${String(value)}`);
  return value;
}

/**
 * Where a tab lands when a move names a surface and no pane. A workspace surface gets a stack of
 * its own beside its stacks; a dock side takes it as the active tab of its first stack, because a
 * side is one strip, never a grid of stacks the user did not ask for.
 */
function appendedTo(surface: Surface, carried: StackNode, options: MoveOptions): LayoutNode {
  if (!isDockSurface(surface) || surface.root === null) {
    return appendStackToTree(surface.root, carried);
  }
  const anchor = panesOf(surface.root)[0];
  if (anchor === undefined) return appendStackToTree(null, carried);
  return seatStackInTree(surface.root, anchor, carried, options);
}

// @unit layout.new-pane-tree The tree of a surface once a new pane's tab is on it
function newPaneTree(
  surface: Surface,
  paneId: string,
  { activate }: { activate: boolean },
): LayoutNode {
  const tab: Tab = { pane: paneId };
  if (isDockSurface(surface)) return appendedTo(surface, stackOf(paneId), { activate });
  const { root } = surface;
  // @call layout.outer-stack-pane-of-tree A silent pane joins the outermost first stack as a tab
  const anchor = activate ? undefined : (outerStackPaneOfTree(root) ?? undefined);
  return anchor !== undefined && root && stackHolding(root, anchor)
    ? addTabToTree(root, anchor, paneId, { activate })
    : appendTabToTree(root, tab);
}

// The tree a drop beside a pane lands in. A pane whose tab the surface does not hold, or a named
// layout tab it does not hold, cannot anchor the drop: seating would silently lose the moved tab.
function anchoredRoot(surface: Surface, targetId: string, options: MoveOptions): LayoutNode {
  const { root } = surface;
  if (
    root === null ||
    !panesOf(root).includes(targetId) ||
    (options.targetTabId !== undefined && findTabInTree(root, options.targetTabId) === null)
  ) {
    throw new PaneAdeError(`the drop target has no tab on surface ${surface.id}: ${targetId}`);
  }
  return root;
}

/*
 * Owns every layout tree. A surface is any area that holds one: a workspace's own, one side
 * of the dock, or a floating window. A pane names its surface in `surface_id`, and its tab is a row
 * of `surface_nodes` on that same surface: the database refuses a pane in two tabs, and a tab on a
 * surface other than its pane's, when the transaction commits.
 * One service reads and edits all of them, so no caller picks a service by kind of surface.
 * A float is deleted in the transaction in which its tree becomes empty.
 *
 * Two writes change where a pane lives: `movePaneIn` (the pane's row and the rows of the two trees
 * in one transaction) and the close path in `LayoutService.removePaneIn` (the row; its tab goes by
 * cascade and `settleIn` collapses what it leaves). Every other edit changes a tree's shape, never
 * which pane belongs to which surface.
 *
 * The lock of a surface is its id, so an operation on one workspace never waits on another, and an
 * operation on a dock side holds only that side. Whole-dock operations hold every side's lock.
 */
export class SurfaceService {
  private readonly listeners = new Set<(surfaceId: string) => void>();

  constructor(
    private readonly db: PaneAdeDatabase,
    private readonly registry: PaneRegistry,
    private readonly now: () => number = Date.now,
  ) {}

  // @unit layout.surface-on-change Subscribe to surface changes and return the unsubscribe
  // A change names the surface whose tree, panes or dock settings changed; a removed surface is named too.
  onChange(listener: (surfaceId: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // @unit layout.surface-notify-after Queue one surface notification for after the commit
  notifyAfter(op: WorkspaceOperation, surfaceId: string): void {
    op.afterCommit(`surface:${surfaceId}`, () => {
      for (const listener of this.listeners) listener(surfaceId);
    });
  }

  // @unit layout.surface-read-all Read every surface, an unreadable tree reported beside its surface
  // A workspace that has not held a pane yet has no row; it is read as an empty surface.
  async readAll(): Promise<SurfaceRead[]> {
    return this.readAllIn(this.db);
  }

  /** Every surface through an executor; see `readAll`. */
  async readAllIn(ex: PaneAdeExecutor): Promise<SurfaceRead[]> {
    const rows = await ex.selectFrom("surfaces").selectAll().execute();
    const nodes = await ex.selectFrom("surface_nodes").selectAll().orderBy("position").execute();
    const nodesOf = new Map<string, StoredNode[]>();
    for (const node of nodes) {
      const own = nodesOf.get(node.surface_id);
      if (own) own.push(node);
      else nodesOf.set(node.surface_id, [node]);
    }
    const reads = rows.map((row) => this.readRow(row, nodesOf.get(row.id) ?? []));
    const known = new Set(rows.map((row) => row.id));
    const workspaces = await ex
      .selectFrom("workspaces")
      .select("id")
      .orderBy("created_at")
      .execute();
    for (const { id } of workspaces) {
      if (!known.has(id)) reads.push({ surface: { id, kind: "workspace", root: null } });
    }
    return reads;
  }

  // @unit layout.surface-read Read one surface, an unreadable tree reported beside it; null when none exists
  async read(surfaceId: string): Promise<SurfaceRead | null> {
    return this.readIn(this.db, surfaceId);
  }

  /** One surface through an executor; see `read`. */
  async readIn(ex: PaneAdeExecutor, surfaceId: string): Promise<SurfaceRead | null> {
    return this.loadIn(ex, surfaceId);
  }

  // One surface; `closedPane` names the pane whose row a close just deleted (see `assembleTree`)
  private async loadIn(
    ex: PaneAdeExecutor,
    surfaceId: string,
    closedPane?: string,
  ): Promise<SurfaceRead | null> {
    const row = await ex
      .selectFrom("surfaces")
      .selectAll()
      .where("id", "=", surfaceId)
      .executeTakeFirst();
    if (row) {
      const nodes = await ex
        .selectFrom("surface_nodes")
        .selectAll()
        .where("surface_id", "=", surfaceId)
        .orderBy("position")
        .execute();
      return this.readRow(row, nodes, closedPane);
    }
    const workspace = await ex
      .selectFrom("workspaces")
      .select("id")
      .where("id", "=", surfaceId)
      .executeTakeFirst();
    return workspace ? { surface: { id: surfaceId, kind: "workspace", root: null } } : null;
  }

  // @unit layout.surface-get Read one surface; a tree that cannot be read is an error, never an empty surface
  // The next write would otherwise replace a whole tree that other panes still depend on. Only
  // `reset` writes over an unreadable tree.
  async get(surfaceId: string): Promise<Surface | null> {
    return this.getIn(this.db, surfaceId);
  }

  /** One surface through an executor; see `get`. */
  async getIn(ex: PaneAdeExecutor, surfaceId: string): Promise<Surface | null> {
    const read = await this.readIn(ex, surfaceId);
    if (read?.error !== undefined) throw new PaneAdeError(read.error);
    return read?.surface ?? null;
  }

  // Assemble the rows of a surface; the reason they cannot be read stays beside its surface
  private readRow(
    row: StoredSurface,
    nodes: readonly StoredNode[],
    closedPane?: string,
  ): SurfaceRead {
    if (row.layout_error !== null) {
      return { surface: surfaceOf(row, null), error: unreadable(row, row.layout_error) };
    }
    if (row.kind === "float" && [row.dx, row.dy, row.width, row.height, row.z].includes(null)) {
      return {
        surface: surfaceOf(row, null),
        error: `float ${row.id} has no geometry; reset the ${resetLabel(row.kind)} to recover`,
      };
    }
    try {
      const tree = assembleTree(nodes, closedPane);
      if (tree === null) return { surface: surfaceOf(row, tree) };
      const parsed = layoutNodeSchema.safeParse(tree);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const at = issue && issue.path.length > 0 ? ` at ${issue.path.join(".")}` : "";
        throw new PaneAdeError(`${issue?.message ?? "invalid shape"}${at}`);
      }
      return { surface: surfaceOf(row, parsed.data) };
    } catch (error) {
      if (!(error instanceof PaneAdeError)) throw error;
      return { surface: surfaceOf(row, null), error: unreadable(row, error.message) };
    }
  }

  // @unit layout.surface-kind Tell what kind of surface an id names, even when its tree cannot be read; null when none
  async kind(surfaceId: string): Promise<Surface["kind"] | null> {
    return this.kindIn(this.db, surfaceId);
  }

  /** The kind of a surface through an executor; see `kind`. */
  async kindIn(ex: PaneAdeExecutor, surfaceId: string): Promise<Surface["kind"] | null> {
    const row = await ex
      .selectFrom("surfaces")
      .selectAll()
      .where("id", "=", surfaceId)
      .executeTakeFirst();
    if (row) return surfaceOf(row, null).kind;
    const workspace = await ex
      .selectFrom("workspaces")
      .select("id")
      .where("id", "=", surfaceId)
      .executeTakeFirst();
    return workspace ? "workspace" : null;
  }

  // @unit layout.surface-ensure-workspace Create a workspace's surface the first time it needs one
  // Throws when the id names neither a surface nor a workspace.
  async ensureIn(ex: PaneAdeExecutor, surfaceId: string): Promise<Surface> {
    const read = await this.readIn(ex, surfaceId);
    if (!read) throw new PaneAdeError(`unknown surface: ${surfaceId}`);
    if (read.error !== undefined) throw new PaneAdeError(read.error);
    const exists = await ex
      .selectFrom("surfaces")
      .select("id")
      .where("id", "=", surfaceId)
      .executeTakeFirst();
    if (!exists) {
      await ex
        .insertInto("surfaces")
        .values({
          id: surfaceId,
          kind: "workspace",
          side: null,
          size: null,
          collapsed: null,
          ord: null,
        })
        .execute();
    }
    return read.surface;
  }

  // @unit layout.surface-create-dock Create the dock's surfaces, one per side
  async createDockSurfacesIn(ex: PaneAdeExecutor, surfaces: readonly DockSurface[]): Promise<void> {
    for (const surface of surfaces) {
      await ex
        .insertInto("surfaces")
        .values({
          id: surface.id,
          kind: "dock",
          side: surface.side,
          size: surface.size ?? null,
          collapsed: surface.collapsed ? 1 : null,
          ord: surface.order,
        })
        .execute();
    }
  }

  // @unit layout.surface-create-float Create a floating window with no pane yet
  // It lands one cascade step from the existing floats, above them all, at the size its first pane's
  // type asks for. The caller seats a pane in the same transaction: a float with no pane is deleted.
  async createFloatIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    floatId: string,
    paneType: string,
  ): Promise<FloatSurface> {
    // @call layout.assert-operation-scope Require the float's lock
    assertOperationScope(op, floatId);
    // @call layout.assert-operation-scope Require the stacking lock
    assertOperationScope(op, FLOAT_ORDER_SCOPE);
    const floats = await this.floatsIn(ex);
    const float: FloatSurface = {
      id: floatId,
      kind: "float",
      root: null,
      ...nextFloatGeometry(floats, this.registry[paneType]?.floatSize),
      z: nextFloatZ(floats),
    };
    await ex
      .insertInto("surfaces")
      .values({
        id: float.id,
        kind: "float",
        side: null,
        size: null,
        collapsed: null,
        ord: null,
        dx: float.dx,
        dy: float.dy,
        width: float.width,
        height: float.height,
        z: float.z,
      })
      .execute();
    this.notifyAfter(op, float.id);
    return float;
  }

  // The floats' stacking and placement, which sit in their `surfaces` rows: no tree is read
  private async floatsIn(ex: PaneAdeExecutor): Promise<FloatSurface[]> {
    const rows = await ex.selectFrom("surfaces").selectAll().where("kind", "=", "float").execute();
    return floatSurfacesOf(rows.map((row) => surfaceOf(row, null)));
  }

  // @unit layout.surface-set-geometry Place a floating window, clamped to the allowed bounds
  // Returns the float as stored, so the caller reads the clamped numbers, never its own input.
  async setGeometryIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    surfaceId: string,
    geometry: FloatGeometry,
  ): Promise<FloatSurface> {
    // @call layout.assert-operation-scope Require the float's lock
    assertOperationScope(op, surfaceId);
    const float = await this.floatIn(ex, surfaceId);
    // @call core.clamp-float-geometry Keep the numbers within bounds
    const clamped = clampFloatGeometry(geometry);
    const moved: FloatSurface = { ...float, ...clamped };
    if (
      clamped.dx === float.dx &&
      clamped.dy === float.dy &&
      clamped.width === float.width &&
      clamped.height === float.height
    ) {
      return float;
    }
    await ex
      .updateTable("surfaces")
      .set({ dx: clamped.dx, dy: clamped.dy, width: clamped.width, height: clamped.height })
      .where("id", "=", surfaceId)
      .execute();
    this.notifyAfter(op, surfaceId);
    return moved;
  }

  // @unit layout.surface-raise Put a floating window above every other float
  // A window already on top is left alone, so a click on it writes and pushes nothing.
  async raiseIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    surfaceId: string,
  ): Promise<FloatSurface> {
    // @call layout.assert-operation-scope Require the float's lock
    assertOperationScope(op, surfaceId);
    // @call layout.assert-operation-scope Require the stacking lock
    assertOperationScope(op, FLOAT_ORDER_SCOPE);
    const float = await this.floatIn(ex, surfaceId);
    const others = (await this.floatsIn(ex)).filter((other) => other.id !== surfaceId);
    if (others.every((other) => other.z < float.z)) return float;
    // @call core.next-float-z Pick a value above every float
    const z = nextFloatZ(others.concat(float));
    await ex.updateTable("surfaces").set({ z }).where("id", "=", surfaceId).execute();
    this.notifyAfter(op, surfaceId);
    return { ...float, z };
  }

  private async floatIn(ex: PaneAdeExecutor, surfaceId: string): Promise<FloatSurface> {
    const surface = await this.getIn(ex, surfaceId);
    if (!surface || !isFloatSurface(surface)) {
      throw new PaneAdeError(`not a floating window: ${surfaceId}`);
    }
    return surface;
  }

  // @unit layout.surface-remove Delete a surface and, with it, its panes and its rows
  // The panes and the tree's rows go with the surface (the database cascades), so a removed
  // workspace leaves none behind.
  async removeIn(op: WorkspaceOperation, ex: PaneAdeExecutor, surfaceId: string): Promise<void> {
    // @call layout.assert-operation-scope Require the surface's lock
    assertOperationScope(op, surfaceId);
    await ex.deleteFrom("surfaces").where("id", "=", surfaceId).execute();
    this.notifyAfter(op, surfaceId);
  }

  // @unit layout.surface-set-root Replace a surface's tree
  // The tree may reference only panes of this surface and may repeat no tab key, within it or, on a
  // dock side, across the dock. A pane of another surface cannot be named here: `movePaneIn` is the way to move it.
  async setRootIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    surfaceId: string,
    root: LayoutNode | null,
  ): Promise<void> {
    // @call layout.assert-operation-scope Require the surface's lock
    assertOperationScope(op, surfaceId);
    // @call layout.surface-ensure-workspace Make sure a workspace has a surface to write
    const surface = await this.ensureIn(ex, surfaceId);
    await this.commitRootIn(op, ex, surface, root);
  }

  // @unit layout.surface-write-root Write a tree built from config or a repair, without the dock's fit rule
  // The fit rule refuses what a user does; a config is the user's explicit choice, and a repair
  // must not refuse to heal a state that is already stored.
  async writeRootIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    surfaceId: string,
    root: LayoutNode | null,
  ): Promise<void> {
    // @call layout.assert-operation-scope Require the surface's lock
    assertOperationScope(op, surfaceId);
    const surface = await this.getIn(ex, surfaceId);
    if (!surface) throw new PaneAdeError(`unknown surface: ${surfaceId}`);
    await this.storeRootIn(ex, surface, root);
    this.notifyAfter(op, surfaceId);
  }

  // @unit layout.surface-seat-pane Put a new pane's tab on its surface, under the rules of a user's edit
  // A dock side takes it as a tab of its first stack, and the fit rule applies; a workspace takes
  // it as a stack of its own, or as a tab of the outermost first stack when it must not take focus.
  async seatPaneIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    surface: Surface,
    paneId: string,
    options: { activate: boolean },
  ): Promise<void> {
    // @call layout.new-pane-tree Choose where the tab lands
    await this.commitRootIn(op, ex, surface, newPaneTree(surface, paneId, options));
  }

  // @unit layout.surface-seat-pane-beside Put a new pane's tab at a drop zone of a pane on its own surface
  // The same placement a move makes (`placeInTree`), without the detour of seating the tab elsewhere
  // first. A target the surface does not hold throws, and so does a zone that cannot hold the tab.
  async seatPaneBesideIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    surface: Surface,
    placement: { paneId: string; targetId: string; zone: PaneDropZone } & MoveOptions,
  ): Promise<void> {
    const { paneId, ...drop } = placement;
    const root = anchoredRoot(surface, drop.targetId, drop);
    // @call layout.place-in-tree Land the tab at the zone
    const placed = placeInTree(root, stackOf(paneId), drop);
    await this.commitRootIn(op, ex, surface, placed);
  }

  // @unit layout.surface-reset Clear an unreadable tree so the next write starts over
  // The only call that replaces a tree it cannot read. The router keeps `surface.set` strict, so recovery is deliberate.
  // A workspace shows the panes that were left without a tab as tabs of one stack, in pane order,
  // so a reset never hides a pane; a dock side takes them back at its next repair.
  async resetIn(op: WorkspaceOperation, ex: PaneAdeExecutor, surfaceId: string): Promise<void> {
    // @call layout.assert-operation-scope Require the surface's lock
    assertOperationScope(op, surfaceId);
    // A float with no tree is deleted, like one whose last pane closed; its panes go with it.
    if ((await this.kindIn(ex, surfaceId)) === "float") return this.removeIn(op, ex, surfaceId);
    await replaceTreeIn(ex, surfaceId, null);
    await ex
      .updateTable("surfaces")
      .set({ layout_error: null })
      .where("id", "=", surfaceId)
      .execute();
    if ((await this.kindIn(ex, surfaceId)) === "workspace") {
      // @call layout.orphan-panes Find the panes the cleared tree left without a tab
      const tabs = (await orphanPanesIn(ex, [surfaceId])).map((pane): Tab => ({ pane: pane.id }));
      const [first] = tabs;
      if (first !== undefined) {
        await replaceTreeIn(ex, surfaceId, { type: "stack", tabs, active: tabKey(first) });
      }
    }
    this.notifyAfter(op, surfaceId);
  }

  // @unit layout.surface-update-dock Change a dock side's size or fold and announce it
  // The change returns the new side, or null for no change.
  async updateDockIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    surfaceId: string,
    change: (surface: DockSurface) => DockSurface | null,
  ): Promise<boolean> {
    // @call layout.assert-operation-scope Require the surface's lock
    assertOperationScope(op, surfaceId);
    const surface = await this.getIn(ex, surfaceId);
    if (!surface || !isDockSurface(surface)) return false;
    const next = change(surface);
    if (!next) return false;
    await ex
      .updateTable("surfaces")
      .set({ size: next.size ?? null, collapsed: next.collapsed ? 1 : null })
      .where("id", "=", surfaceId)
      .execute();
    this.notifyAfter(op, surfaceId);
    return true;
  }

  // @unit layout.surface-store-root Normalize a tree against the panes of its surface and store it as rows
  // A tab key held twice, in this tree or by another surface, is refused by the unique keys of the
  // table, so no sibling surface is read for it.
  private async storeRootIn(
    ex: PaneAdeExecutor,
    surface: Surface,
    root: LayoutNode | null,
  ): Promise<void> {
    const panes = await ex
      .selectFrom("panes")
      .select("id")
      .where("surface_id", "=", surface.id)
      .execute();
    // @call layout.normalize-layout-tree Normalize the tree
    const normalized =
      root === null ? null : normalizeLayoutTree(root, new Set(panes.map((pane) => pane.id)));
    // A float holds a pane or it does not exist, in the transaction that empties it.
    if (isFloatSurface(surface) && normalized === null) {
      await ex.deleteFrom("surfaces").where("id", "=", surface.id).execute();
      return;
    }
    // @call layout.replace-tree Replace the surface's rows
    await replaceTreeIn(ex, surface.id, normalized);
  }

  // @unit layout.surface-commit-root Store a tree after the lock check and the fit rule, and announce it
  private async commitRootIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    surface: Surface,
    root: LayoutNode | null,
  ): Promise<void> {
    // @call layout.assert-operation-scope Require the surface's lock
    assertOperationScope(op, surface.id);
    await this.assertFitAloneIn(ex, surface, root);
    await this.storeRootIn(ex, surface, root);
    this.notifyAfter(op, surface.id);
  }

  // @unit layout.surface-fit-alone Refuse a dock side where a fit pane shares the space
  // A pane sized to its content (`fixedSize: "fit"`, the bar) fills its dock side
  // alone: no tab, split, nest or drop joins it, so its side never needs a strip
  // or a handle. A workspace surface never holds one (`movePaneIn` keeps it out), so only a side is checked.
  private async assertFitAloneIn(
    ex: PaneAdeExecutor,
    surface: Surface,
    root: LayoutNode | null,
  ): Promise<void> {
    if (!isDockSurface(surface)) return;
    const ids = panesOf(root);
    if (ids.length < 2) return;
    const types = new Map(
      (await listPaneRowsIn(ex, this.registry, surface.id)).map((pane) => [pane.id, pane.type]),
    );
    const fit = ids.find(
      (paneId) => this.registry[types.get(paneId) ?? ""]?.traits?.fixedSize === "fit",
    );
    if (fit !== undefined) {
      throw new PaneAdeError(
        `the ${types.get(fit)} pane ${fit} is alone on the ${surface.side} dock side`,
      );
    }
  }

  // @unit layout.surface-split Split a pane, inserting a duplicate beside it on the same surface
  // The new pane inherits the source pane's type and config unless the caller overrides them.
  // With `within` (the maximized tab's key) a split of that pane tab nests inside it, so the new
  // pane stays in the root; a split beside a pane inside a layout root already stays in it.
  async splitIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    sourcePaneId: string,
    dir: LayoutDir,
    input: DuplicateInput = {},
    within?: string,
  ): Promise<Pane<string, unknown> | null> {
    assertLayoutDir(dir);
    const nest = within === sourcePaneId;
    return this.duplicateIn(op, ex, sourcePaneId, input, (root, sourceId, id) =>
      nest ? nestSplitInTree(root, sourceId, id, dir) : splitBesideInTree(root, sourceId, id, dir),
    );
  }

  // @unit layout.surface-add-tab Add a duplicate of a pane as a new tab right after it
  // The new tab inherits the anchor's type and config unless overridden, and becomes the active
  // tab. A fixed-size pane cannot hold tabs.
  async addTabIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    anchorPaneId: string,
    input: DuplicateInput = {},
  ): Promise<Pane<string, unknown> | null> {
    const anchor = await getPaneRowIn(ex, this.registry, anchorPaneId);
    if (anchor && this.registry[anchor.type]?.traits?.fixedSize === "fit") {
      throw new PaneAdeError("a fixed-size pane cannot hold tabs");
    }
    return this.duplicateIn(op, ex, anchorPaneId, input, (root, sourceId, id, surface) =>
      // A dock side puts the tab right after its anchor; a workspace stack takes it last.
      isDockSurface(surface)
        ? addTabAfterInTree(root, sourceId, id, { activate: input.activate })
        : addTabToTree(root, sourceId, id, { activate: input.activate }),
    );
  }

  // @unit layout.surface-duplicate Create a duplicate of a pane and place its tab on the source's surface
  // Shared by split and add-tab: the caller supplies how the new tab joins the tree. A source with
  // no tab of its own in the tree still gets its duplicate a stack, so no pane is left without a tab.
  private async duplicateIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    sourcePaneId: string,
    input: DuplicateInput,
    place: (root: LayoutNode, sourceId: string, newId: string, surface: Surface) => LayoutNode,
  ): Promise<Pane<string, unknown> | null> {
    const source = await getPaneRowIn(ex, this.registry, sourcePaneId);
    if (!source) return null;
    // @call layout.assert-operation-scope Require the surface's lock before the copy's row is written
    assertOperationScope(op, source.surfaceId);
    const surface = await this.getIn(ex, source.surfaceId);
    if (!surface) return null;
    // @call layout.validate-pane-type Validate pane type
    const type =
      input.type !== undefined ? validatePaneType(this.registry, input.type) : source.type;
    // A copy of the same type keeps the source's config (a workspace copy as its pane type says a
    // copy keeps it, a dock copy as is); a pane of another type starts with its own. A config the
    // caller passed is used as is. A copy is never named: a tab's name belongs to its tab, not to
    // the pane it copies.
    // @call layout.copied-config Let the pane type choose what a workspace copy keeps
    const sameType = type === source.type;
    const kept = isDockSurface(surface) ? source.config : copiedConfig(this.registry, source);
    const config = parsePaneConfigWith(
      this.registry,
      type,
      input.config ?? (sameType ? kept : undefined),
    );
    const created = await insertPaneRowIn(ex, this.registry, {
      surfaceId: surface.id,
      type,
      config,
      // A tab or split is opened from its source, so a review added beside a chat knows the chat.
      openedBy: source.id,
      now: this.now(),
    });
    const placed = surface.root
      ? applyEdit(surface.root, (root) => place(root, source.id, created.id, surface))
      : null;
    await this.commitRootIn(
      op,
      ex,
      surface,
      placed ?? appendTabToTree(surface.root, { pane: created.id }),
    );
    return created;
  }

  // @unit layout.surface-change-stack Rewrite the tree that holds a pane
  // Persists and notifies only when the tree changed.
  private async changeStackIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    paneId: string,
    edit: TreeEdit,
  ): Promise<boolean> {
    const pane = await getPaneRowIn(ex, this.registry, paneId);
    if (!pane) return false;
    // @call layout.assert-operation-scope Require the surface's lock
    assertOperationScope(op, pane.surfaceId);
    const surface = await this.getIn(ex, pane.surfaceId);
    if (!surface?.root) return false;
    const next = applyEdit(surface.root, edit);
    if (!next) return false;
    await this.commitRootIn(op, ex, surface, next);
    return true;
  }

  // @unit layout.surface-activate Make a pane the active tab of its stack
  activateIn(op: WorkspaceOperation, ex: PaneAdeExecutor, paneId: string): Promise<boolean> {
    return this.changeStackIn(op, ex, paneId, stackEdits.activate(paneId));
  }

  // @unit layout.surface-move-tab Shift a tab one place within its stack's strip
  // The pane's own tab, or the layout tab `layoutTabId` names; the pane only locates the surface.
  moveTabIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    paneId: string,
    delta: 1 | -1,
    layoutTabId?: string,
  ): Promise<boolean> {
    return this.changeStackIn(op, ex, paneId, stackEdits.moveTab(layoutTabId ?? paneId, delta));
  }

  // @unit layout.surface-set-header Set or clear the header position override of a pane's stack
  setHeaderIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    paneId: string,
    header: StackHeader | null,
  ): Promise<boolean> {
    return this.changeStackIn(op, ex, paneId, stackEdits.setHeader(paneId, header));
  }

  // @unit layout.surface-rename-tab Name or unname a pane's own tab
  renameTabIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    paneId: string,
    title: string | undefined,
  ): Promise<boolean> {
    return this.changeStackIn(op, ex, paneId, stackEdits.renameTab(paneId, title));
  }

  // @unit layout.surface-rename-layout-tab Name or unname the innermost layout tab around a pane
  renameLayoutTabIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    paneId: string,
    title: string | null,
  ): Promise<boolean> {
    return this.changeStackIn(op, ex, paneId, stackEdits.renameLayoutTab(paneId, title));
  }

  // @unit layout.surface-unnest Replace the innermost layout tab around a pane by the panes it holds
  unnestIn(op: WorkspaceOperation, ex: PaneAdeExecutor, paneId: string): Promise<boolean> {
    return this.changeStackIn(op, ex, paneId, stackEdits.unnest(paneId));
  }

  // @unit layout.surface-move-pane Move a pane, or the layout tab around it, onto a surface or beside another pane
  // The one way a pane changes surface. A move within a surface rearranges its tree; a move between
  // surfaces changes the pane rows and both trees in this transaction, so the row and the tab can
  // never disagree. Everything is checked before the first write: a move that cannot land (an
  // unknown target, or a target inside the moved tab) writes nothing and returns false. The
  // operation must hold the lock of both surfaces.
  async movePaneIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    paneId: string,
    target: MoveTarget,
    options: MoveOptions = {},
  ): Promise<boolean> {
    const source = await getPaneRowIn(ex, this.registry, paneId);
    if (!source) return false;
    const beside =
      "targetId" in target ? await getPaneRowIn(ex, this.registry, target.targetId) : null;
    if ("targetId" in target && !beside) return false;
    const destinationId = beside ? beside.surfaceId : "surfaceId" in target ? target.surfaceId : "";
    // @call layout.assert-operation-scope Require the lock of both surfaces
    assertOperationScope(op, source.surfaceId);
    assertOperationScope(op, destinationId);
    const from = await this.getIn(ex, source.surfaceId);
    const to = source.surfaceId === destinationId ? from : await this.getIn(ex, destinationId);
    if (!to && source.surfaceId !== destinationId) {
      throw new PaneAdeError(`unknown surface: ${destinationId}`);
    }
    if (!from || !to) return false;
    if (beside && from.kind === "workspace" && to.kind === "workspace" && from.id !== to.id) {
      throw new PaneAdeError("cannot move a pane across workspaces");
    }
    if (!from.root) return false;
    // @call layout.moved-tab-of Find the tab the move starts from
    const tab = movedTabOf(from.root, source.id, options.layoutTabId);
    // @call layout.carried-stack Add the tabs of its stack when the whole group moves
    const carried = tab && carriedStack(from.root, tabKey(tab), options);
    if (!tab || !carried) return false;
    const panes = carried.tabs.flatMap(tabPanes);
    if (beside && panes.includes(beside.id)) return false;

    const zone = "zone" in target ? target.zone : "center";
    // @call layout.lift-carried Take the carried tabs out of the source tree
    const lifted = liftCarried(from.root, carried);
    if (from.id === to.id) {
      const rearranged = beside
        ? moveTabInTree(from.root, tabKey(tab), beside.id, zone, options)
        : appendedTo({ ...from, root: lifted }, carried, options);
      const changed = applyEdit(from.root, () => rearranged);
      if (!changed) return false;
      await this.commitRootIn(op, ex, from, changed);
      await this.expandIn(ex, from);
      return true;
    }

    await this.assertMovableIn(ex, carried.tabs, panes, to);
    const seat = beside ? { id: beside.id, root: anchoredRoot(to, beside.id, options) } : null;
    // @call layout.surface-ensure-workspace Create a workspace's surface when the pane is its first
    await this.ensureIn(ex, to.id);
    // @call layout.surface-hand-over Give the tab's panes to the destination surface
    await this.handOverIn(ex, panes, to.id);
    await this.commitRootIn(op, ex, from, lifted);
    // @call layout.place-in-tree Land the carried tabs beside the target
    const landed = seat
      ? placeInTree(seat.root, carried, { ...options, targetId: seat.id, zone })
      : appendedTo(to, carried, options);
    await this.commitRootIn(op, ex, to, landed);
    await this.expandIn(ex, to);
    if (to.kind === "workspace") {
      for (const id of panes) {
        // @call layout.prune-mobile-views Drop the pane from the views it no longer belongs to
        for (const workspaceId of await pruneMobileViewsIn(ex, id, to.id)) {
          this.notifyAfter(op, workspaceId);
        }
      }
    }
    return true;
  }

  // @unit layout.surface-move-to-float Move a pane, or the layout tab around it, into a new floating window
  // The window opens with the default geometry of the moved pane's type. A move that cannot land
  // (an unknown pane, or the pane already alone in its float) writes nothing and returns false.
  // The operation must hold the lock of the pane's surface and of `floatId`, and `FLOAT_ORDER_SCOPE`.
  async moveToFloatIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    paneId: string,
    floatId: string,
    options: Pick<MoveOptions, "layoutTabId"> = {},
  ): Promise<boolean> {
    const source = await getPaneRowIn(ex, this.registry, paneId);
    if (!source) return false;
    const from = await this.getIn(ex, source.surfaceId);
    const tab = from?.root ? movedTabOf(from.root, source.id, options.layoutTabId) : null;
    if (!from?.root || !tab) return false;
    // A float whose only content moves would be replaced by a copy of itself.
    if (isFloatSurface(from) && panesOf(from.root).every((id) => tabPanes(tab).includes(id))) {
      return false;
    }
    // @call layout.surface-create-float Open the window the pane lands in
    await this.createFloatIn(op, ex, floatId, source.type);
    // @call layout.surface-move-pane Hand the pane and its tab to the window
    const moved = await this.movePaneIn(op, ex, paneId, { surfaceId: floatId }, options);
    if (!moved) await ex.deleteFrom("surfaces").where("id", "=", floatId).execute();
    return moved;
  }

  // A pane landing on a folded dock side opens it, so the user sees where it went
  private async expandIn(ex: PaneAdeExecutor, surface: Surface): Promise<void> {
    if (!isDockSurface(surface) || !surface.collapsed) return;
    await ex
      .updateTable("surfaces")
      .set({ collapsed: null })
      .where("id", "=", surface.id)
      .execute();
  }

  // The checks a move between surfaces makes before it writes: a fit pane stays on its dock side, and
  // a layout tab holding one cannot move at all
  private async assertMovableIn(
    ex: PaneAdeExecutor,
    tabs: readonly Tab[],
    panes: readonly string[],
    to: Surface,
  ): Promise<void> {
    for (const paneId of panes) {
      const pane = await getPaneRowIn(ex, this.registry, paneId);
      if (pane?.type === undefined || this.registry[pane.type]?.traits?.fixedSize !== "fit")
        continue;
      if (tabs.some((tab) => "layout" in tab && tabPanes(tab).includes(paneId))) {
        throw new PaneAdeError(
          `a ${pane.type} pane is fixed-size, so its layout tab cannot move: ${paneId}`,
        );
      }
      // A fit pane is alone on a dock side, so no workspace or float tree takes it.
      if (to.kind !== "dock") {
        throw new PaneAdeError(`a ${pane.type} pane stays in the dock: ${paneId}`);
      }
    }
  }

  // @unit layout.surface-hand-over Give panes to another surface
  // Only the owning rows change; the caller places the tabs in the same transaction.
  private async handOverIn(
    ex: PaneAdeExecutor,
    paneIds: readonly string[],
    surfaceId: string,
  ): Promise<void> {
    for (const paneId of paneIds) {
      await ex
        .updateTable("panes")
        .set({ surface_id: surfaceId, updated_at: this.now() })
        .where("id", "=", paneId)
        .execute();
    }
  }

  // @unit layout.surface-settle Collapse what a closed pane's tab left behind in its surface's tree
  // Called by the close path after the pane row is gone, in the same transaction. The tab went with
  // the row (the database cascades), so a stack may hold no tab and a split one child; the surface
  // is read with that hollow shape tolerated and nothing else (see `assembleTree`), normalized and
  // stored. A tree that is damaged in any other way makes the close fail. A float left with no pane is deleted.
  async settleIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    surfaceId: string,
    closedPane: string,
  ): Promise<void> {
    // @call layout.assert-operation-scope Require the surface's lock
    assertOperationScope(op, surfaceId);
    const read = await this.loadIn(ex, surfaceId, closedPane);
    if (!read) return;
    if (read.error !== undefined) throw new PaneAdeError(read.error);
    await this.commitRootIn(op, ex, read.surface, read.surface.root);
  }
}
