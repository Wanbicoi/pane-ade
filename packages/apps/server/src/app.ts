import type { Composition } from "@pane-ade/composition/server";
import {
  type DockConfig,
  type DockSide,
  dockSurfaceId,
  type FloatGeometry,
  type FloatSurface,
  type LayoutDir,
  type LayoutNode,
  newFloatSurfaceId,
  type Pane,
  PaneAdeError,
  type PaneDropZone,
  type StackHeader,
  type Workspace,
} from "@pane-ade/core";
import { createLogger } from "@pane-ade/core/logger";
import type { PaneAdeExecutor, WorkspaceOperation } from "@pane-ade/db";
import {
  type DockService,
  type DuplicateInput,
  FLOAT_ORDER_SCOPE,
  type LayoutService,
  type MoveOptions,
  type MoveTarget,
  type OpenPaneInput,
  type PaneUpdatePatch,
  type SurfaceService,
  type WorkspaceOperations,
} from "@pane-ade/layout";
import type { PaneContext, PaneRestartResult, PaneStartResult } from "@pane-ade/sdk";
import type { PaneRuntime, PaneRuntimeStartOptions } from "@pane-ade/sdk/server";
import type { WorkspaceService } from "@pane-ade/workspace";

const log = createLogger("server");

type AppCreatePaneInput = Omit<OpenPaneInput, "surfaceId"> & {
  /** Omitted, the active workspace's surface; a floating pane names none. */
  surfaceId?: string;
  /** Where the new pane lands beside, in or around another pane; its surface is the pane's. */
  drop?: { targetId: string; zone: PaneDropZone; targetTabId?: string; surfaceEdge?: boolean };
};

type UpdatePanePatch = Omit<PaneUpdatePatch, "sort">;

// @unit server.assert-pane-owner Refuse a write under a lock the pane's surface no longer matches
// The pane may have changed surface between the read that chose the locks and the lock being taken.
function assertOwner(pane: Pane, lockedSurfaceId: string): void {
  if (pane.surfaceId !== lockedSurfaceId) {
    throw new PaneAdeError("a pane changed owner while it was being edited; try again");
  }
}

/*
 * NOTE: What the application layer needs from a boot's services. A subset of
 * `PaneAdeServices`, so the application can be built as soon as its inputs exist
 * and never reaches back into a process-wide cache.
 */
export interface ApplicationServices {
  operations: WorkspaceOperations;
  workspaces: WorkspaceService;
  surfaces: SurfaceService;
  layout: LayoutService;
  dock: DockService;
  composition: Composition;
  /** NOTE: The dock the config currently asks for, read live so a reset follows config edits. */
  dockConfig(): DockConfig;
  paneRuntimes: Readonly<Record<string, PaneRuntime>>;
  paneCloseHooks: readonly ((pane: Pane) => Promise<void>)[];
}

export class Application {
  constructor(private readonly services: ApplicationServices) {}

  // @unit server.app-operations The process-wide workspace operation runner
  private get operations() {
    return this.services.operations;
  }

  // @unit server.app-resolve-surface Resolve the surface for a mutation: the one named, else the active workspace's
  private async resolveSurfaceId(surfaceId?: string): Promise<string> {
    const resolved = surfaceId ?? (await this.services.workspaces.getActiveId());
    if (!resolved) throw new PaneAdeError("no active workspace");
    return resolved;
  }

  // @unit server.app-with-pane Run a pane mutation under the pane's scope lock
  // Locks the pane's surface, re-reads the pane inside the lock,
  // and runs the task only when the pane still exists.
  private async withPane<T>(
    paneId: string,
    task: (pane: Pane, op: WorkspaceOperation) => Promise<T>,
  ): Promise<T | null> {
    // @call layout.get-pane Load pane
    const pane = await this.services.layout.getPane(paneId);
    if (!pane) return null;
    return this.operations.run([pane.surfaceId], async (op) => {
      const current = await this.services.layout.getPane(paneId);
      if (!current) return null;
      // @call server.assert-pane-owner Refuse when the pane left the locked surface
      assertOwner(current, pane.surfaceId);
      return task(current, op);
    });
  }

  // @unit server.app-create-pane Create a pane
  // Resolves the surface; the layout service serializes creation
  // and writes the pane and its tab in one transaction. A floating pane opens in a float of its own
  // and so names no surface.
  async createPane(input: AppCreatePaneInput): Promise<Pane> {
    if (input.drop) {
      // @call server.app-create-pane-at Open the pane at the drop zone in one transaction
      return this.createPaneAt(input, input.drop);
    }
    // @call layout.opens-floating Tell whether the pane opens in a float
    if (this.services.layout.opensFloating(input)) {
      // @call layout.create-pane Create the float and its pane
      return this.services.layout.createPane(input);
    }
    // @call server.app-resolve-surface Resolve surface
    const surfaceId = await this.resolveSurfaceId(input.surfaceId);
    // @call layout.create-pane Create pane
    return this.services.layout.createPane({ ...input, surfaceId });
  }

  // @unit server.app-create-pane-at Create a pane and drop it on a zone of another pane in one transaction
  // The pane opens on its target's surface with its tab at the zone, so a reader never sees it on the way. A floating open, or a surface named besides the target, is refused.
  private async createPaneAt(
    input: AppCreatePaneInput,
    drop: NonNullable<AppCreatePaneInput["drop"]>,
  ): Promise<Pane> {
    if (input.surfaceId !== undefined || input.floating === true) {
      throw new PaneAdeError("a pane opened at a drop zone takes its target's surface");
    }
    const { drop: _drop, floating: _floating, ...rest } = input;
    // @call layout.get-pane Load the target pane
    const target = await this.services.layout.getPane(drop.targetId);
    if (!target) throw new PaneAdeError(`the drop target does not exist: ${drop.targetId}`);
    return this.operations.run([target.surfaceId], (op) =>
      op.transaction(async (trx) => {
        // @call layout.create-pane-row-in Create the pane without a tab
        const { pane, surface } = await this.services.layout.createPaneRowIn(op, trx, {
          ...rest,
          surfaceId: target.surfaceId,
        });
        // @call layout.surface-seat-pane-beside Put its tab at the zone
        await this.services.surfaces.seatPaneBesideIn(op, trx, surface, {
          paneId: pane.id,
          targetId: drop.targetId,
          zone: drop.zone,
          targetTabId: drop.targetTabId,
          surfaceEdge: drop.surfaceEdge,
        });
        return pane;
      }),
    );
  }

  // @unit server.app-update-pane Update a pane
  async updatePane(paneId: string, patch: UpdatePanePatch): Promise<Pane | null> {
    // @call layout.update-pane-in Update pane in one transaction
    return this.withPane(paneId, (pane, op) =>
      op.transaction((trx) => this.services.layout.updatePaneIn(op, trx, pane.id, patch)),
    );
  }

  // @unit server.app-close-pane Close a pane
  // Runs pane cleanup (which kills any live process) under the lock
  // and outside any transaction, then removes the pane in one transaction.
  // `activate` names the pane to show in its place: it is activated in the same transaction,
  // so the stack goes straight from the closed tab to that one. It may sit on another surface
  // (a dock side), so both surfaces are locked.
  async closePane(
    paneId: string,
    options: { force?: boolean; activate?: string | undefined } = {},
  ): Promise<boolean> {
    // @call layout.get-pane Load pane
    const pane = await this.services.layout.getPane(paneId);
    if (!pane) return false;
    // @call server.app-find-pane Load the pane to activate, for its scope
    const successor = await this.findPane(options.activate);
    const scopes = [pane.surfaceId, ...(successor ? [successor.surfaceId] : [])];
    // @call server.app-close-pane-locked Close pane under the lock
    return this.operations.run(scopes, (op) =>
      this.closePaneIn(op, pane, { force: options.force === true, activate: successor }),
    );
  }

  // @unit server.app-find-pane Load a pane by an id that may be missing or name no pane
  private async findPane(paneId: string | undefined): Promise<Pane | undefined> {
    if (paneId === undefined) return undefined;
    // @call layout.get-pane Load pane
    return (await this.services.layout.getPane(paneId)) ?? undefined;
  }

  // @unit server.app-close-all-panes Close every closable pane of one surface, or of every workspace
  // Without a surface id the panes of every workspace surface close; a dock side and a float are never included.
  // Panes whose type refuses to close are kept.
  async closeAllPanes(surfaceId?: string): Promise<number> {
    // @call workspace.list List workspaces
    const ids = surfaceId
      ? [surfaceId]
      : (await this.services.workspaces.list()).map((workspace) => workspace.id);
    let closed = 0;
    for (const id of ids) {
      // @call layout.list-panes List the surface's panes
      for (const pane of await this.services.layout.listPanes(id)) {
        // @call layout.service-is-closable Skip panes whose type cannot be closed
        if (!this.services.layout.isClosable(pane)) continue;
        // @call server.app-close-pane Close pane
        if (await this.closePane(pane.id)) closed += 1;
      }
    }
    return closed;
  }

  // @unit server.app-close-all-floats Close every closable pane of every float and delete the floats that cannot be read
  // A float that cannot be read is invisible to the shell, so this is its recovery from the UI: it
  // is reset like `layout.reset` on its id, which deletes it with its panes.
  async closeAllFloats(): Promise<number> {
    // @call layout.surface-read-all Read every surface
    const floats = (await this.services.surfaces.readAll()).filter(
      (read) => read.surface.kind === "float",
    );
    let closed = 0;
    for (const read of floats) {
      if (read.error !== undefined) {
        // @call server.app-reset-surface Delete the float that cannot be read
        await this.resetSurface(read.surface.id);
        continue;
      }
      // @call layout.list-panes List the float's panes
      for (const pane of await this.services.layout.listPanes(read.surface.id)) {
        // @call layout.service-is-closable Skip panes whose type cannot be closed
        if (!this.services.layout.isClosable(pane)) continue;
        // @call server.app-close-pane Close pane
        if (await this.closePane(pane.id)) closed += 1;
      }
    }
    return closed;
  }

  // @unit server.run-pane-close-hooks Run pane cleanup for a pane
  // Hooks are composed in `services.ts`; the app layer does not know
  // which pane owns the pane's runtime data.
  private async runPaneCloseHooks(pane: Pane): Promise<void> {
    // NOTE: Sequential: hooks are composed in pane order and may share the pane's runtime.
    log.debug("pane.close-hooks", {
      paneId: pane.id,
      type: pane.type,
      hooks: this.services.paneCloseHooks.length,
    });
    for (const hook of this.services.paneCloseHooks) {
      await hook(pane);
    }
    log.debug("pane.close-hooks-done", { paneId: pane.id });
  }

  // @unit server.app-close-pane-locked Close a pane under the scope lock, hooks before the transaction
  // The pane and the pane to activate are the ones that were read to choose the locks; each must
  // still sit on the surface that was locked for it.
  private async closePaneIn(
    op: WorkspaceOperation,
    locked: Pane,
    options: { force: boolean; activate: Pane | undefined },
  ): Promise<boolean> {
    const paneId = locked.id;
    // @call layout.get-pane Re-read pane under the lock
    const current = await this.services.layout.getPane(paneId);
    if (!current) return false;
    // @call server.assert-pane-owner Refuse when the pane left the locked surface
    assertOwner(current, locked.surfaceId);
    if (!options.force) {
      // @call layout.service-assert-closable Refuse panes that cannot be closed
      this.services.layout.assertClosable(current);
    }
    // @call server.run-pane-close-hooks Run pane cleanup
    await this.runPaneCloseHooks(current);
    // @call server.app-find-pane Re-read the pane to activate under the lock
    const successor = await this.findPane(options.activate?.id);
    // @call server.assert-pane-owner Refuse when the pane to activate left its locked surface
    if (successor && options.activate) assertOwner(successor, options.activate.surfaceId);
    await op.transaction(async (trx) => {
      // @call layout.remove-pane-in Remove the pane in one transaction
      await this.services.layout.removePaneIn(op, trx, paneId);
      // @call layout.surface-activate Show the named pane in the closed pane's place
      if (successor) await this.services.surfaces.activateIn(op, trx, successor.id);
    });
    return true;
  }

  // @unit server.app-split-pane Split a pane in the given direction
  async splitPane(
    paneId: string,
    dir: LayoutDir,
    input: DuplicateInput = {},
    within?: string,
  ): Promise<Pane | null> {
    // @call layout.surface-split Split the pane on whichever surface holds it
    return this.withPane(paneId, (pane, op) =>
      op.transaction((trx) => this.services.surfaces.splitIn(op, trx, pane.id, dir, input, within)),
    );
  }

  // @unit server.app-add-tab Add a duplicate of a pane as a new tab in its stack
  async addTab(paneId: string, input: DuplicateInput = {}): Promise<Pane | null> {
    // @call layout.surface-add-tab Add the tab beside the pane on its surface
    return this.withPane(paneId, (pane, op) =>
      op.transaction((trx) => this.services.surfaces.addTabIn(op, trx, pane.id, input)),
    );
  }

  // @unit server.app-activate-pane Make a pane the active tab of its stack
  async activatePane(paneId: string): Promise<boolean> {
    // @call layout.surface-activate Activate the pane on its surface
    const changed = await this.withPane(paneId, (pane, op) =>
      op.transaction((trx) => this.services.surfaces.activateIn(op, trx, pane.id)),
    );
    return changed ?? false;
  }

  // @unit server.app-move-tab Shift a tab one place within its stack
  async moveTab(paneId: string, delta: 1 | -1, layoutTabId?: string): Promise<boolean> {
    // @call layout.surface-move-tab Move the tab on its surface
    const moved = await this.withPane(paneId, (pane, op) =>
      op.transaction((trx) =>
        this.services.surfaces.moveTabIn(op, trx, pane.id, delta, layoutTabId),
      ),
    );
    return moved ?? false;
  }

  // @unit server.app-set-stack-header Set or clear the header position override of a pane's stack
  async setStackHeader(paneId: string, header: StackHeader | null): Promise<boolean> {
    // @call layout.surface-set-header Set the header on the pane's surface
    const changed = await this.withPane(paneId, (pane, op) =>
      op.transaction((trx) => this.services.surfaces.setHeaderIn(op, trx, pane.id, header)),
    );
    return changed ?? false;
  }

  // @unit server.app-unnest-pane Replace the innermost layout tab around a pane by the panes it holds
  async unnestPane(paneId: string): Promise<boolean> {
    // @call layout.surface-unnest Unnest on the pane's surface
    const changed = await this.withPane(paneId, (pane, op) =>
      op.transaction((trx) => this.services.surfaces.unnestIn(op, trx, pane.id)),
    );
    return changed ?? false;
  }

  // @unit server.app-rename-layout-tab Name the layout tab around a pane
  async renameLayoutTab(paneId: string, title: string | null): Promise<boolean> {
    // @call layout.surface-rename-layout-tab Rename on the pane's surface
    const changed = await this.withPane(paneId, (pane, op) =>
      op.transaction((trx) => this.services.surfaces.renameLayoutTabIn(op, trx, pane.id, title)),
    );
    return changed ?? false;
  }

  // @unit server.app-rename-pane Name a pane itself
  async renamePane(paneId: string, title: string | undefined): Promise<boolean> {
    // @call layout.rename-pane-in Rename the pane in its own transaction
    const changed = await this.withPane(paneId, (pane, op) =>
      op.transaction((trx) => this.services.layout.renamePaneIn(op, trx, pane.id, title)),
    );
    return changed ?? false;
  }

  // @unit server.app-rename-tab Name a pane's own tab
  async renameTab(paneId: string, title: string | undefined): Promise<boolean> {
    // @call layout.surface-rename-tab Rename on the pane's surface
    const changed = await this.withPane(paneId, (pane, op) =>
      op.transaction((trx) => this.services.surfaces.renameTabIn(op, trx, pane.id, title)),
    );
    return changed ?? false;
  }

  // @unit server.app-move-pane Move a pane, or the layout tab around it, beside another pane, or group it with it as tabs
  // One operation holds both surfaces, in sorted order, and one
  // transaction makes the ownership change and the tree edits atomic.
  async movePane(
    paneId: string,
    targetId: string,
    zone: PaneDropZone,
    options: MoveOptions = {},
  ): Promise<boolean> {
    // @call layout.get-pane Load the dragged pane
    const source = await this.services.layout.getPane(paneId);
    // @call layout.get-pane Load the target pane
    const target = await this.services.layout.getPane(targetId);
    if (!source || !target) return false;
    return this.operations.run([source.surfaceId, target.surfaceId], (op) =>
      op.transaction((trx) =>
        this.movePaneIn(
          op,
          trx,
          source.id,
          source.surfaceId,
          { targetId: target.id, zone },
          options,
        ),
      ),
    );
  }

  // @unit server.app-move-pane-locked Move a pane under the surface locks
  // The pane may have changed surface between the read that chose the locks and the lock being
  // taken; a move then asks the caller to try again rather than write under the wrong lock.
  private async movePaneIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    paneId: string,
    lockedSurfaceId: string,
    target: MoveTarget,
    options: MoveOptions,
  ): Promise<boolean> {
    // @call layout.get-pane Re-read the dragged pane in the transaction
    const source = await this.services.layout.getPaneIn(ex, paneId);
    if (!source) return false;
    // @call server.assert-pane-owner Refuse when the pane left the locked surface
    assertOwner(source, lockedSurfaceId);
    // @call layout.surface-move-pane Move the pane, its tab and both trees together
    return this.services.surfaces.movePaneIn(op, ex, paneId, target, options);
  }

  // @unit server.app-move-pane-to-dock Put a pane, or the layout tab named, on a dock side, creating the stack on an empty side
  async movePaneToDock(
    paneId: string,
    side: DockSide,
    options: Pick<MoveOptions, "layoutTabId" | "wholeStack"> = {},
  ): Promise<boolean> {
    // @call layout.get-pane Load pane
    const pane = await this.services.layout.getPane(paneId);
    if (!pane) return false;
    return this.operations.run([pane.surfaceId, dockSurfaceId(side)], (op) =>
      op.transaction((trx) =>
        this.movePaneIn(
          op,
          trx,
          paneId,
          pane.surfaceId,
          { surfaceId: dockSurfaceId(side) },
          options,
        ),
      ),
    );
  }

  // @unit server.app-move-pane-to-float Put a pane, or the layout tab named, in a new floating window
  // The window opens with its pane type's default geometry; a pane alone in its float stays where it is.
  async movePaneToFloat(paneId: string, layoutTabId?: string): Promise<boolean> {
    // @call layout.get-pane Load pane
    const pane = await this.services.layout.getPane(paneId);
    if (!pane) return false;
    const floatId = newFloatSurfaceId();
    return this.operations.run([pane.surfaceId, floatId, FLOAT_ORDER_SCOPE], (op) =>
      op.transaction(async (trx) => {
        // @call layout.get-pane Re-read pane in the transaction
        const held = await this.services.layout.getPaneIn(trx, paneId);
        if (!held) return false;
        // @call server.assert-pane-owner Refuse when the pane left the locked surface
        assertOwner(held, pane.surfaceId);
        // @call layout.surface-move-to-float Open the window and hand it the pane and its tab
        return this.services.surfaces.moveToFloatIn(op, trx, paneId, floatId, { layoutTabId });
      }),
    );
  }

  // @unit server.app-set-float-geometry Place a floating window; the stored, clamped geometry comes back
  async setFloatGeometry(surfaceId: string, geometry: FloatGeometry): Promise<FloatSurface> {
    // @call layout.surface-set-geometry Clamp and store the geometry
    return this.operations.run([surfaceId], (op) =>
      op.transaction((trx) => this.services.surfaces.setGeometryIn(op, trx, surfaceId, geometry)),
    );
  }

  // @unit server.app-raise-float Put a floating window above the others
  async raiseFloat(surfaceId: string): Promise<FloatSurface> {
    // @call layout.surface-raise Raise the window, unless it is on top
    return this.operations.run([surfaceId, FLOAT_ORDER_SCOPE], (op) =>
      op.transaction((trx) => this.services.surfaces.raiseIn(op, trx, surfaceId)),
    );
  }

  // @unit server.app-move-pane-to-workspace Put a dock pane into a workspace that has no panes, or a float pane or layout tab into any other workspace
  // A single dock pane leaves the dock for an empty layout only: the pane becomes the workspace's
  // only stack. A float pane or a layout tab moves whole from any surface and is appended to the workspace's stacks.
  async movePaneToWorkspace(
    paneId: string,
    workspaceId: string,
    layoutTabId?: string,
  ): Promise<boolean> {
    // @call layout.get-pane Load pane
    const pane = await this.services.layout.getPane(paneId);
    if (!pane) return false;
    // @call layout.surface-kind Read the kind of surface the pane sits on
    const kind = await this.services.surfaces.kind(pane.surfaceId);
    if (layoutTabId === undefined && kind === "workspace") return false;
    if (pane.surfaceId === workspaceId) return false;
    return this.operations.run([pane.surfaceId, workspaceId], (op) =>
      op.transaction(async (ex) => {
        // @call layout.get-pane Re-read pane in the transaction
        const held = await this.services.layout.getPaneIn(ex, paneId);
        if (!held || held.surfaceId !== pane.surfaceId) return false;
        if (layoutTabId === undefined && kind === "dock") {
          // @call layout.surface-get Read the workspace's tree
          const destination = await this.services.surfaces.getIn(ex, workspaceId);
          if (destination?.root) return false;
        }
        // @call layout.surface-move-pane Hand the pane and its tab to the workspace
        return this.services.surfaces.movePaneIn(
          op,
          ex,
          paneId,
          { surfaceId: workspaceId },
          { layoutTabId },
        );
      }),
    );
  }

  // @unit server.app-set-surface Write a surface's tree
  // An empty tree deletes a float, so its panes are cleaned up first, as a close would.
  async setSurface(surfaceId: string, root: LayoutNode | null): Promise<void> {
    return this.operations.run([surfaceId], async (op) => {
      if (root === null) await this.releaseFloatPanes(surfaceId);
      // @call layout.surface-set-root Write the tree in one transaction
      await op.transaction((trx) => this.services.surfaces.setRootIn(op, trx, surfaceId, root));
    });
  }

  // @unit server.app-release-float-panes Run pane cleanup for the panes of a float that is about to be deleted with them
  // Other surfaces keep their panes when a tree is cleared, so only a float is released.
  private async releaseFloatPanes(surfaceId: string): Promise<void> {
    // @call layout.surface-kind Read the kind of surface
    if ((await this.services.surfaces.kind(surfaceId)) !== "float") return;
    // @call layout.list-panes List the float's panes
    for (const pane of await this.services.layout.listPanes(surfaceId)) {
      // @call server.run-pane-close-hooks Run pane cleanup
      await this.runPaneCloseHooks(pane);
    }
  }

  // @unit server.app-reset-surface Clear a surface's stored tree so a corrupt one starts over
  // The only write allowed to replace a tree it cannot read, so
  // recovery from a corrupt layout is deliberate. The surface service notifies,
  // which drops the shell's `layoutError`. A float that cannot be read is deleted with its panes.
  async resetSurface(surfaceId: string): Promise<void> {
    return this.operations.run([surfaceId], async (op) => {
      await this.releaseFloatPanes(surfaceId);
      // @call layout.surface-reset Clear the stored tree
      await op.transaction((trx) => this.services.surfaces.resetIn(op, trx, surfaceId));
    });
  }

  // @unit server.app-add-workspace Add a workspace with an empty layout
  // A path that already has a workspace returns it untouched.
  async addWorkspace(path: string, host?: string): Promise<Workspace> {
    // @call workspace.add Add the workspace
    return this.services.workspaces.add(path, host);
  }

  // @unit server.app-reset-dock Close the dock's panes and seed it again from config
  async resetDock(): Promise<void> {
    // @call server.run-pane-close-hooks Run pane cleanup for each dock pane
    const closePane = async (paneId: string): Promise<void> => {
      const pane = await this.services.layout.getPane(paneId);
      if (pane) await this.runPaneCloseHooks(pane);
    };
    // @call layout.dock-reset Re-seed the dock
    await this.services.dock.reset(this.services.dockConfig(), closePane);
  }

  // @unit server.app-set-dock-size Store the pixel size of a dock side
  async setDockSize(side: DockSide, size: number): Promise<boolean> {
    // @call layout.dock-set-size Store the size
    return this.services.dock.setSize(side, size);
  }

  // @unit server.app-set-dock-collapsed Collapse or expand one dock side
  async setDockCollapsed(side: DockSide, collapsed: boolean): Promise<boolean> {
    // @call layout.dock-set-collapsed Collapse or expand the side
    return this.services.dock.setCollapsed(side, collapsed);
  }

  // @unit server.app-toggle-dock-collapse Collapse or expand every collapsible dock side
  async toggleDockCollapse(): Promise<boolean> {
    // @call layout.dock-toggle-collapse Toggle the dock
    return this.services.dock.toggleCollapse();
  }

  // @unit server.app-activate-workspace Activate a workspace
  async activateWorkspace(workspaceId: string): Promise<void> {
    // @call workspace.activate-in Activate workspace in one transaction
    return this.operations.run([workspaceId], (op) =>
      op.transaction((trx) => this.services.workspaces.activateIn(op, trx, workspaceId)),
    );
  }

  // @unit server.app-remove-workspace Remove a workspace and tear down its live state
  // Lists the workspace panes, runs every pane cleanup hook under the
  // lock, then deletes the workspace and its surface (and so its panes) in one transaction.
  // Process teardown is process state and cannot join that transaction, so the hooks run before
  // it opens; a failing hook aborts before any DB write. Only a workspace is removed: a dock
  // side's surface is no workspace, so its id is refused before any hook runs.
  async removeWorkspace(workspaceId: string): Promise<void> {
    // @call workspace.get Check the id names a workspace
    if (!(await this.services.workspaces.get(workspaceId))) {
      throw new PaneAdeError(`workspace not found: ${workspaceId}`);
    }
    return this.operations.run([workspaceId], (op) => this.removeWorkspaceIn(op, workspaceId));
  }

  // @unit server.app-remove-workspace-in Run the pane hooks under the lock, then delete the workspace in one transaction
  private async removeWorkspaceIn(op: WorkspaceOperation, workspaceId: string): Promise<void> {
    // @call layout.list-panes List workspace panes
    const panes = await this.services.layout.listPanes(workspaceId);
    for (const pane of panes) {
      // @call server.run-pane-close-hooks Run pane cleanup
      await this.runPaneCloseHooks(pane);
    }
    await op.transaction(async (trx) => {
      // @call layout.surface-remove Delete the workspace's surface and its panes
      await this.services.surfaces.removeIn(op, trx, workspaceId);
      // @call workspace.remove-in Remove the workspace row
      await this.services.workspaces.removeIn(op, trx, workspaceId);
    });
  }

  // @unit server.app-start-pane Start a pane runtime if needed
  // Serialized with pane/workspace mutations. The runtime belongs to
  // the pane's package; the app layer only dispatches by pane type. No
  // transaction is open while the runtime starts.
  async startPane(
    paneId: string,
    opts: PaneRuntimeStartOptions,
    context: PaneContext = {},
  ): Promise<PaneStartResult | undefined> {
    // @call layout.get-pane Load pane
    const pane = await this.services.layout.getPane(paneId);
    if (!pane) return undefined;
    // @call server.app-start-pane-locked Start the pane runtime under the lock
    return this.operations.run([pane.surfaceId], () => this.startPaneLocked(paneId, opts, context));
  }

  // @unit server.app-start-pane-locked Start a pane runtime under the workspace lock
  private async startPaneLocked(
    paneId: string,
    opts: PaneRuntimeStartOptions,
    context: PaneContext,
  ): Promise<PaneStartResult | undefined> {
    // @call layout.get-pane Re-read pane under the lock
    const current = await this.services.layout.getPane(paneId);
    if (!current) return undefined;
    const runtime = this.services.paneRuntimes[current.type];
    if (!runtime?.start) return undefined;
    // @call server.app-context-pane Resolve the workspace a pane of a dock side or a float runs in
    const contextual = await this.contextPane(current, context);
    return runtime.start(contextual, opts);
  }

  // @unit server.app-context-pane Give a pane on a dock side or in a float the workspace its caller works in as its context
  // A pane on a surface that is not a workspace's (a dock side, a float) belongs to no workspace, so a runtime would find
  // no path for it. It runs in the workspace its caller works in, else in the
  // workspace that is active when it starts (a script names none). A runtime reads the workspace
  // it runs in as `pane.surfaceId`: on a workspace's own surface that is its own id, and here it is the
  // workspace the context resolved.
  private async contextPane(pane: Pane, context: PaneContext): Promise<Pane> {
    // @call layout.surface-kind Read the kind of surface the pane sits on
    if ((await this.services.surfaces.kind(pane.surfaceId)) === "workspace") return pane;
    // @call workspace.get-active-id Read the active workspace
    const workspaceId = context.workspaceId ?? (await this.services.workspaces.getActiveId());
    if (!workspaceId) {
      throw new PaneAdeError(`no active workspace to run a ${pane.surfaceId} pane in`);
    }
    // @call workspace.get Check the workspace the caller named exists
    if (!(await this.services.workspaces.get(workspaceId))) {
      throw new PaneAdeError(`workspace not found: ${workspaceId}`);
    }
    return { ...pane, surfaceId: workspaceId };
  }

  // @unit server.app-restart-pane Restart a pane runtime
  async restartPane(
    paneId: string,
    context: PaneContext = {},
  ): Promise<PaneRestartResult | undefined> {
    // @call layout.get-pane Load pane
    const pane = await this.services.layout.getPane(paneId);
    if (!pane) return undefined;
    // @call server.app-restart-pane-locked Restart the pane runtime under the lock
    return this.operations.run([pane.surfaceId], () => this.restartPaneLocked(paneId, context));
  }

  // @unit server.app-restart-pane-locked Restart a pane runtime under the workspace lock
  private async restartPaneLocked(
    paneId: string,
    context: PaneContext,
  ): Promise<PaneRestartResult | undefined> {
    // @call layout.get-pane Re-read pane under the lock
    const current = await this.services.layout.getPane(paneId);
    if (!current) return undefined;
    const runtime = this.services.paneRuntimes[current.type];
    if (!runtime?.restart) return undefined;
    // @call server.app-context-pane Resolve the workspace a pane of a dock side or a float runs in
    const contextual = await this.contextPane(current, context);
    const info = await runtime.restart(contextual);
    return info === undefined ? undefined : { info };
  }
}

// @unit server.app-create Create the application layer for one boot
export function createApplication(services: ApplicationServices): Application {
  return new Application(services);
}
