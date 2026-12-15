import {
  newFloatSurfaceId,
  type Pane,
  PaneAdeError,
  type PaneRegistry,
  parsePaneConfigWith,
  type Surface,
} from "@pane-ade/core";
import { createLogger } from "@pane-ade/core/logger";
import type { MobileAction, MobileView } from "@pane-ade/core/mobile-view";
import type { PaneAdeDatabase, PaneAdeExecutor, WorkspaceOperation } from "@pane-ade/db";
import {
  applyMobileActionIn,
  getMobileViewIn,
  listMobileViewsIn,
  pruneMobileViewsIn,
} from "./mobile-views.ts";
import type { WorkspaceOperations } from "./operations.ts";
import {
  getPaneRowIn,
  insertPaneRowIn,
  listEveryPaneRowIn,
  listPaneRowsIn,
  toPane,
} from "./pane-rows.ts";
import {
  assertOperationScope,
  FLOAT_ORDER_SCOPE,
  type SurfaceService,
  validatePaneType,
} from "./surface.ts";

export { DockService } from "./dock.ts";
export { KeyedMutex } from "./mutex.ts";
export { WorkspaceOperations } from "./operations.ts";
export type { DuplicateInput, MoveOptions, MoveTarget } from "./surface.ts";
export { DOCK_SCOPES, FLOAT_ORDER_SCOPE, SurfaceService } from "./surface.ts";
export { ViewStore } from "./view-store.ts";

export interface CreatePaneInput {
  /** The surface the pane opens on; a workspace's id names its own surface. */
  surfaceId: string;
  type: string;
  config?: unknown;
  /**
   * `false` keeps what the user sees: the pane joins the outermost first stack as a tab
   * without becoming its active tab. Default `true`. A tab of a chosen pane is `addTab`.
   */
  activate?: boolean;
  /** The pane this one is opened from (`Pane.openedBy`); omit when none. */
  openedBy?: string;
}

/** A new pane as a caller asks for it: on a surface it names, or in a new float. */
export type OpenPaneInput = Omit<CreatePaneInput, "surfaceId"> & {
  /** The surface the pane opens on; refused together with `floating`. */
  surfaceId?: string;
  /**
   * `true` opens the pane as the only tab of a new float surface, and so does a pane type with
   * `defaultFloating` unless this says `false`.
   */
  floating?: boolean;
};

export interface PaneUpdatePatch {
  config?: unknown;
  sort?: number;
}

const log = createLogger("layout");

// @unit layout.is-closable Whether a pane's type lets it be closed
// Unregistered types are closable, so a removed pane's panes can
// always be cleaned up.
function isClosable(registry: PaneRegistry, pane: Pane<string, unknown>): boolean {
  return registry[pane.type]?.traits?.closable !== false;
}

/*
 * Owns the pane rows: create, update, rename, close, and the mobile views that show them. A pane
 * lives on one surface and its tab sits in that surface's tree; the `SurfaceService` owns the trees,
 * so a pane is created and closed together with its tab, in one transaction.
 */
export class LayoutService {
  constructor(
    private readonly db: PaneAdeDatabase,
    private readonly registry: PaneRegistry,
    private readonly operations: WorkspaceOperations,
    private readonly surfaces: SurfaceService,
    private readonly now: () => number = Date.now,
  ) {}

  // @unit layout.list-panes List the panes of one surface
  async listPanes(surfaceId: string): Promise<Pane<string, unknown>[]> {
    return this.listPanesIn(this.db, surfaceId);
  }

  // @unit layout.list-panes-in List the panes of one surface through an executor
  async listPanesIn(ex: PaneAdeExecutor, surfaceId: string): Promise<Pane<string, unknown>[]> {
    return listPaneRowsIn(ex, this.registry, surfaceId);
  }

  // @unit layout.list-all-panes List the panes of every surface
  async listAllPanes(): Promise<Pane<string, unknown>[]> {
    return listEveryPaneRowIn(this.db, this.registry);
  }

  // @unit layout.get-pane Get one pane
  async getPane(id: string): Promise<Pane<string, unknown> | null> {
    return this.getPaneIn(this.db, id);
  }

  // @unit layout.get-pane-in Get one pane through an executor
  async getPaneIn(ex: PaneAdeExecutor, id: string): Promise<Pane<string, unknown> | null> {
    return getPaneRowIn(ex, this.registry, id);
  }

  // @unit layout.find-tiled-pane-of-type Find a tiled pane of a type on any workspace surface
  // Prefers the given workspace's surface, else the oldest pane. The panes of a float and
  // of a dock side are never returned.
  async findTiledPaneOfType(
    type: string,
    preferredWorkspaceId: string | null,
  ): Promise<Pane<string, unknown> | null> {
    return this.findTiledPaneOfTypeIn(this.db, type, preferredWorkspaceId);
  }

  // @unit layout.find-tiled-pane-of-type-in Find a tiled pane of a type through an executor
  async findTiledPaneOfTypeIn(
    ex: PaneAdeExecutor,
    type: string,
    preferredWorkspaceId: string | null,
  ): Promise<Pane<string, unknown> | null> {
    const rows = await ex
      .selectFrom("panes")
      .selectAll()
      .where("type", "=", type)
      .where("surface_id", "in", (workspaceSurfaces) =>
        workspaceSurfaces.selectFrom("surfaces").select("id").where("kind", "=", "workspace"),
      )
      .orderBy("created_at", "asc")
      .execute();
    const row = rows.find((candidate) => candidate.surface_id === preferredWorkspaceId) ?? rows[0];
    return row ? toPane(this.registry, row) : null;
  }

  // @unit layout.opens-floating Tell whether a new pane opens in a float of its own
  // A pane type can default to floating; an explicit `floating` flag wins.
  opensFloating(input: Pick<OpenPaneInput, "type" | "floating">): boolean {
    return (input.floating ?? this.registry[input.type]?.defaultFloating) === true;
  }

  // @unit layout.create-pane Create a pane
  // Persists the pane and puts its tab on the surface's tree, or in a new float when it opens floating.
  async createPane(input: OpenPaneInput): Promise<Pane<string, unknown>> {
    const { floating: _floating, surfaceId, ...rest } = input;
    if (!this.opensFloating(input)) {
      if (surfaceId === undefined)
        throw new PaneAdeError("a pane that does not float needs a surface");
      return this.operations.run([surfaceId], (op) =>
        op.transaction((trx) => this.createPaneIn(op, trx, { ...rest, surfaceId })),
      );
    }
    if (surfaceId !== undefined) {
      throw new PaneAdeError("a floating pane opens in a float of its own, so it names no surface");
    }
    const floatId = newFloatSurfaceId();
    return this.operations.run([floatId, FLOAT_ORDER_SCOPE], (op) =>
      op.transaction(async (trx) => {
        // @call layout.surface-create-float Open the window the pane lands in
        await this.surfaces.createFloatIn(op, trx, floatId, rest.type);
        // @call layout.create-pane-in Create the pane as the window's only tab
        return this.createPaneIn(op, trx, { ...rest, surfaceId: floatId });
      }),
    );
  }

  // @unit layout.assert-fits-float Refuse a pane type sized to its content on a float
  // Such a pane (the bar) fills a dock side alone; no float takes it, however the float is named.
  private assertFitsFloat(type: string, surface: Surface): void {
    if (surface.kind === "float" && this.registry[type]?.traits?.fixedSize === "fit") {
      throw new PaneAdeError(`a ${type} pane stays in the dock`);
    }
  }

  // @unit layout.create-pane-in Create a pane in the caller's transaction
  // Its tab joins the surface's tree under the rules of a user's edit, so a dock side keeps a fit pane alone.
  async createPaneIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    input: CreatePaneInput,
  ): Promise<Pane<string, unknown>> {
    // @call layout.create-pane-row-in Create the pane row
    const { pane, surface } = await this.createPaneRowIn(op, ex, input);
    // @call layout.surface-seat-pane Put the pane's tab on the surface
    await this.surfaces.seatPaneIn(op, ex, surface, pane.id, {
      activate: input.activate !== false,
    });
    return pane;
  }

  // @unit layout.create-pane-row-in Create a pane's row without its tab
  // For a caller that writes the whole tree itself, as the dock seed does.
  async createPaneRowIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    input: CreatePaneInput,
  ): Promise<{ pane: Pane<string, unknown>; surface: Surface }> {
    // @call layout.assert-operation-scope Require the surface's lock
    assertOperationScope(op, input.surfaceId);
    // @call layout.validate-pane-type Validate pane type
    const type = validatePaneType(this.registry, input.type);
    const config = parsePaneConfigWith(this.registry, type, input.config);
    if (input.openedBy !== undefined && !(await this.getPaneIn(ex, input.openedBy))) {
      throw new PaneAdeError(
        `the pane a new pane is opened from does not exist: ${input.openedBy}`,
      );
    }
    // @call layout.surface-ensure-workspace Read the surface before the first write
    const surface = await this.surfaces.ensureIn(ex, input.surfaceId);
    // @call layout.assert-fits-float Refuse a pane type that stays in the dock
    this.assertFitsFloat(type, surface);
    const pane = await insertPaneRowIn(ex, this.registry, {
      surfaceId: surface.id,
      type,
      config,
      openedBy: input.openedBy,
      now: this.now(),
    });
    // @call layout.surface-notify-after Notify the surface change
    this.surfaces.notifyAfter(op, surface.id);
    return { pane, surface };
  }

  // @unit layout.update-pane Update a pane
  async updatePane(id: string, patch: PaneUpdatePatch): Promise<Pane<string, unknown> | null> {
    // @call layout.get-pane Load pane
    const existing = await this.getPane(id);
    if (!existing) return null;
    return this.operations.run([existing.surfaceId], (op) =>
      op.transaction((trx) => this.updatePaneIn(op, trx, id, patch)),
    );
  }

  // @unit layout.update-pane-in Update a pane in the caller's transaction
  async updatePaneIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    id: string,
    patch: PaneUpdatePatch,
  ): Promise<Pane<string, unknown> | null> {
    // @call layout.get-pane Load pane
    const existing = await this.getPaneIn(ex, id);
    if (!existing) return null;
    const config =
      patch.config !== undefined
        ? parsePaneConfigWith(this.registry, existing.type, patch.config)
        : undefined;
    await ex
      .updateTable("panes")
      .set({
        ...(config !== undefined ? { config: JSON.stringify(config) } : {}),
        ...(patch.sort !== undefined ? { sort: patch.sort } : {}),
        updated_at: this.now(),
      })
      .where("id", "=", id)
      .execute();
    // @call layout.get-pane Reload pane
    const pane = await this.getPaneIn(ex, id);
    if (pane) {
      // @call layout.surface-notify-after Notify the surface change
      this.surfaces.notifyAfter(op, pane.surfaceId);
    }
    return pane;
  }

  // @unit layout.service-rename-pane Name a pane itself; its tab follows unless the tab has a name of its own
  async renamePane(paneId: string, title: string | undefined): Promise<boolean> {
    const existing = await this.getPane(paneId);
    if (!existing) return false;
    // @call layout.rename-pane-in Rename under the pane's scope lock
    return this.operations.run([existing.surfaceId], (op) =>
      op.transaction((trx) => this.renamePaneIn(op, trx, paneId, title)),
    );
  }

  // @unit layout.rename-pane-in Name a pane in the caller's transaction
  async renamePaneIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    paneId: string,
    title: string | undefined,
  ): Promise<boolean> {
    const existing = await this.getPaneIn(ex, paneId);
    if (!existing || existing.title === title) return false;
    await ex
      .updateTable("panes")
      .set({ title: title ?? null, updated_at: this.now() })
      .where("id", "=", paneId)
      .execute();
    // @call layout.surface-notify-after Notify the surface change
    this.surfaces.notifyAfter(op, existing.surfaceId);
    return true;
  }

  // @unit layout.service-assert-closable Refuse to close a pane whose type declares it cannot be closed
  assertClosable(pane: Pane<string, unknown>): void {
    // @call layout.is-closable Check the pane type's closable trait
    if (!isClosable(this.registry, pane)) {
      throw new PaneAdeError(`a ${pane.type} pane cannot be closed`);
    }
  }

  // @unit layout.service-is-closable Whether a pane's type lets it be closed; never throws, unregistered types are closable
  isClosable(pane: Pane<string, unknown>): boolean {
    // @call layout.is-closable Check the pane type's closable trait
    return isClosable(this.registry, pane);
  }

  // @unit layout.remove-pane-in Remove a pane and its tab in the caller's transaction
  // The tab's row goes with the pane's (the database cascades), and its surface collapses what the
  // tab left, so no later repair is needed. The pane's close hooks are the caller's to run first
  // (`Application.closePane`): this deletes rows and runs no pane code.
  async removePaneIn(op: WorkspaceOperation, ex: PaneAdeExecutor, id: string): Promise<void> {
    // @call layout.get-pane Load pane
    const existing = await this.getPaneIn(ex, id);
    if (!existing) return;
    // @call layout.assert-operation-scope Require the surface's lock
    assertOperationScope(op, existing.surfaceId);
    await ex.deleteFrom("panes").where("id", "=", id).execute();
    log.debug("pane.removed", {
      paneId: id,
      surfaceId: existing.surfaceId,
      type: existing.type,
    });
    // @call layout.surface-settle Collapse what the pane's tab left in its tree
    await this.surfaces.settleIn(op, ex, existing.surfaceId, id);
    // @call layout.surface-notify-after Notify the surface change
    this.surfaces.notifyAfter(op, existing.surfaceId);
    // @call layout.prune-mobile-views Drop the pane from the mobile views that show it
    for (const workspaceId of await pruneMobileViewsIn(ex, id)) {
      this.surfaces.notifyAfter(op, workspaceId);
    }
  }

  // @unit layout.service-get-mobile-view Read a workspace's mobile view
  async getMobileView(workspaceId: string): Promise<MobileView> {
    return getMobileViewIn(this.db, workspaceId);
  }

  // @unit layout.service-mobile-action Change a workspace's mobile view for every phone
  // Showing or pinning names a pane, which must be on the workspace's surface, on a dock side or in
  // a float: the view never holds a pane the phone could not open.
  async applyMobileAction(workspaceId: string, action: MobileAction): Promise<void> {
    return this.operations.run([workspaceId], (op) =>
      op.transaction(async (trx) => {
        if ("paneId" in action) {
          // @call layout.get-pane Load the pane the request names
          const pane = await this.getPaneIn(trx, action.paneId);
          const kind = pane ? await this.surfaces.kindIn(trx, pane.surfaceId) : null;
          if (!pane || (pane.surfaceId !== workspaceId && kind !== "dock" && kind !== "float")) {
            throw new PaneAdeError(`pane ${action.paneId} is not in workspace ${workspaceId}`);
          }
        }
        // @call layout.apply-mobile-action Change the stored view
        await applyMobileActionIn(trx, workspaceId, action);
        this.surfaces.notifyAfter(op, workspaceId);
      }),
    );
  }

  // @unit layout.list-mobile-views-service Read every workspace's mobile view
  async listMobileViews(): Promise<Record<string, MobileView>> {
    return listMobileViewsIn(this.db);
  }
}
