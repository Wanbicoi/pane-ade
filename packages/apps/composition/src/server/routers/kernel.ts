import { floatSurfaceSchema } from "@pane-ade/core/schema";
import {
  dockSetCollapsedParams,
  dockSetSizeParams,
  fileWatchParams,
  floatRaiseParams,
  floatSetGeometryParams,
  mobileUpdateParams,
  paneAddTabParams,
  paneCloseAllParams,
  paneCloseParams,
  paneCreateParams,
  paneIdParams,
  paneListParams,
  paneMoveParams,
  paneMoveTabParams,
  paneMoveToDockParams,
  paneMoveToFloatParams,
  paneMoveToWorkspaceParams,
  paneRenameLayoutTabParams,
  paneRenameParams,
  paneRenameTabParams,
  paneSetStackHeaderParams,
  paneSplitParams,
  paneUpdateParams,
  paneViewStateSchema,
  surfaceGetParams,
  surfaceSetParams,
  workspaceCreateParams,
  workspaceIdParams,
  workspaceListDirsParams,
  workspaceRecentParams,
  workspaceRenameParams,
  workspaceSetIconParams,
} from "@pane-ade/protocol";
import { t } from "@pane-ade/sdk/server";
import { z } from "zod";
import type { AppRouterDeps } from "../deps.ts";

// @unit composition.trpc-kernel-deps Services the kernel fragment reads directly
// Pane, surface, and workspace procedures live here
// until they move down into their domains. The composition root
// passes the same concrete services it passes the merged router.
type KernelRouterDeps = Pick<
  AppRouterDeps,
  "layout" | "surfaces" | "workspaces" | "app" | "fileWatcher" | "views"
>;

// @unit composition.trpc-kernel-router tRPC fragment for the kernel procedures
// Built with the shared SDK `t`. Core domain outputs (pane,
// workspace, surface, snapshot) stay inferred from the concrete services;
// only the trivially known booleans and voids are refined.
function buildKernelRouter(deps: KernelRouterDeps) {
  const { layout, surfaces, workspaces, app, fileWatcher, views } = deps;
  return t.router({
    pane: t.router({
      // @call layout.list-panes List panes
      list: t.procedure.input(paneListParams).query(async ({ input }) => {
        const surfaceId = input?.surfaceId ?? (await workspaces.getActiveId());
        return surfaceId ? layout.listPanes(surfaceId) : [];
      }),
      // @call server.app-create-pane Create pane
      create: t.procedure.input(paneCreateParams).mutation(({ input }) =>
        app.createPane({
          surfaceId: input.surfaceId,
          type: input.type,
          config: input.config,
          floating: input.floating,
          activate: input.activate,
          openedBy: input.openedBy,
          drop: input.drop,
        }),
      ),
      // @call server.app-update-pane Update pane
      update: t.procedure
        .input(paneUpdateParams)
        .mutation(({ input }) => app.updatePane(input.paneId, { config: input.config })),
      // @call server.app-close-pane Close pane
      close: t.procedure
        .input(paneCloseParams)
        .output(z.boolean())
        .mutation(({ input }) => app.closePane(input.paneId, { activate: input.activate })),
      // @call server.app-close-all-panes Close all panes, or one surface's
      closeAll: t.procedure
        .input(paneCloseAllParams)
        .output(z.number())
        .mutation(({ input }) => app.closeAllPanes(input.surfaceId)),
      // @call server.app-split-pane Split pane
      split: t.procedure
        .input(paneSplitParams)
        .mutation(({ input }) =>
          app.splitPane(
            input.paneId,
            input.dir,
            { type: input.type, config: input.config },
            input.within,
          ),
        ),
      // @call server.app-add-tab Add tab
      addTab: t.procedure.input(paneAddTabParams).mutation(({ input }) =>
        app.addTab(input.paneId, {
          type: input.type,
          config: input.config,
          activate: input.activate,
        }),
      ),
      // @call server.app-activate-pane Activate pane
      activate: t.procedure
        .input(paneIdParams)
        .output(z.boolean())
        .mutation(({ input }) => app.activatePane(input.paneId)),
      // @call layout.view-set Store a pane's view state
      setView: t.procedure
        .input(paneViewStateSchema)
        .output(z.void())
        .mutation(async ({ input }) => {
          // NOTE: A write for a pane that closed meanwhile would leave an entry nothing forgets.
          // @call layout.get-pane Load pane
          if (!(await layout.getPane(input.paneId))) return;
          views.set(input);
        }),
      // @call server.app-move-tab Move tab
      moveTab: t.procedure
        .input(paneMoveTabParams)
        .output(z.boolean())
        .mutation(({ input }) => app.moveTab(input.paneId, input.delta, input.layoutTabId)),
      // @call server.app-set-stack-header Set stack header
      setStackHeader: t.procedure
        .input(paneSetStackHeaderParams)
        .output(z.boolean())
        .mutation(({ input }) => app.setStackHeader(input.paneId, input.header)),
      // @call server.app-unnest-pane Unnest the layout tab around a pane
      unnest: t.procedure
        .input(paneIdParams)
        .output(z.boolean())
        .mutation(({ input }) => app.unnestPane(input.paneId)),
      // @call server.app-rename-pane Name a pane itself
      rename: t.procedure
        .input(paneRenameParams)
        .output(z.boolean())
        .mutation(({ input }) => app.renamePane(input.paneId, input.title ?? undefined)),
      // @call server.app-rename-tab Name a pane's own tab
      renameTab: t.procedure
        .input(paneRenameTabParams)
        .output(z.boolean())
        .mutation(({ input }) => app.renameTab(input.paneId, input.title ?? undefined)),
      // @call server.app-rename-layout-tab Name the layout tab around a pane
      renameLayoutTab: t.procedure
        .input(paneRenameLayoutTabParams)
        .output(z.boolean())
        .mutation(({ input }) => app.renameLayoutTab(input.paneId, input.title)),
      // @call server.app-move-pane-to-dock Move pane to the dock
      moveToDock: t.procedure
        .input(paneMoveToDockParams)
        .output(z.boolean())
        .mutation(({ input }) =>
          app.movePaneToDock(input.paneId, input.side, {
            layoutTabId: input.layoutTabId,
            wholeStack: input.wholeStack,
          }),
        ),
      // @call server.app-move-pane-to-float Move pane into a new float
      moveToFloat: t.procedure
        .input(paneMoveToFloatParams)
        .output(z.boolean())
        .mutation(({ input }) => app.movePaneToFloat(input.paneId, input.layoutTabId)),
      // @call server.app-move-pane-to-workspace Move a dock or float pane into a workspace
      moveToWorkspace: t.procedure
        .input(paneMoveToWorkspaceParams)
        .output(z.boolean())
        .mutation(({ input }) =>
          app.movePaneToWorkspace(input.paneId, input.workspaceId, input.layoutTabId),
        ),
      // @call server.app-move-pane Move pane
      move: t.procedure
        .input(paneMoveParams)
        .output(z.boolean())
        .mutation(({ input }) =>
          app.movePane(input.paneId, input.targetId, input.zone, {
            activate: input.activate,
            layoutTabId: input.layoutTabId,
            targetTabId: input.targetTabId,
            wholeStack: input.wholeStack,
            surfaceEdge: input.surfaceEdge,
          }),
        ),
    }),
    dock: t.router({
      // @call server.app-reset-dock Reset the dock
      reset: t.procedure.output(z.void()).mutation(() => app.resetDock()),
      // @call server.app-set-dock-size Store a dock side size
      setSize: t.procedure
        .input(dockSetSizeParams)
        .output(z.boolean())
        .mutation(({ input }) => app.setDockSize(input.side, input.size)),
      // @call server.app-set-dock-collapsed Collapse or expand a dock side
      setCollapsed: t.procedure
        .input(dockSetCollapsedParams)
        .output(z.boolean())
        .mutation(({ input }) => app.setDockCollapsed(input.side, input.collapsed)),
      // @call server.app-toggle-dock-collapse Collapse or expand the whole dock
      toggleCollapse: t.procedure.output(z.boolean()).mutation(() => app.toggleDockCollapse()),
    }),
    float: t.router({
      // @call server.app-set-float-geometry Place a float; the clamped surface comes back
      setGeometry: t.procedure
        .input(floatSetGeometryParams)
        .output(floatSurfaceSchema)
        .mutation(({ input }) =>
          app.setFloatGeometry(input.surfaceId, {
            dx: input.dx,
            dy: input.dy,
            width: input.width,
            height: input.height,
          }),
        ),
      // @call server.app-raise-float Raise a float above the others
      raise: t.procedure
        .input(floatRaiseParams)
        .output(floatSurfaceSchema)
        .mutation(({ input }) => app.raiseFloat(input.surfaceId)),
      // @call server.app-close-all-floats Close every float pane and delete the floats that cannot be read
      closeAll: t.procedure.output(z.number()).mutation(() => app.closeAllFloats()),
    }),
    file: t.router({
      // @call workspace.watch-files Watch the files a pane shows
      watch: t.procedure
        .input(fileWatchParams)
        .output(z.void())
        .mutation(async ({ input }) => {
          await fileWatcher.setPane(input.paneId, input.workspaceId, input.paths);
        }),
    }),
    surface: t.router({
      // @call layout.surface-get Read a surface
      get: t.procedure.input(surfaceGetParams).query(({ input }) => surfaces.get(input.surfaceId)),
      // @call server.app-set-surface Set a surface's tree
      set: t.procedure
        .input(surfaceSetParams)
        .output(z.void())
        .mutation(({ input }) => app.setSurface(input.surfaceId, input.root)),
    }),
    layout: t.router({
      // @call server.app-reset-surface Reset a workspace's unreadable layout
      reset: t.procedure
        .input(workspaceIdParams)
        .output(z.void())
        .mutation(({ input }) => app.resetSurface(input.workspaceId)),
    }),
    mobile: t.router({
      // @call layout.service-mobile-action Change a workspace's mobile view for every phone
      update: t.procedure
        .input(mobileUpdateParams)
        .output(z.void())
        .mutation(({ input }) => layout.applyMobileAction(input.workspaceId, input.action)),
    }),
    workspace: t.router({
      // @call workspace.list List workspaces
      list: t.procedure.query(() => workspaces.list()),
      // @call workspace.get-active-id Read the workspace the user has open
      active: t.procedure.query(() => workspaces.getActiveId()),
      // @call workspace.recent List removed workspaces to add again
      recent: t.procedure
        .input(workspaceRecentParams)
        .query(({ input }) => workspaces.recent(input.host)),
      // @call workspace.list-dirs Complete a typed folder path
      listDirs: t.procedure
        .input(workspaceListDirsParams)
        .query(({ input }) => workspaces.listDirs(input.path, input.host)),
      // @call server.app-add-workspace Add workspace
      create: t.procedure
        .input(workspaceCreateParams)
        .mutation(({ input }) => app.addWorkspace(input.path, input.host)),
      // @call server.app-activate-workspace Activate workspace
      activate: t.procedure
        .input(workspaceIdParams)
        .output(z.void())
        .mutation(({ input }) => app.activateWorkspace(input.workspaceId)),
      // @call workspace.rename Rename workspace
      rename: t.procedure
        .input(workspaceRenameParams)
        .mutation(({ input }) => workspaces.rename(input.workspaceId, input.name)),
      // @call workspace.set-icon Give the workspace its bar icon
      setIcon: t.procedure
        .input(workspaceSetIconParams)
        .mutation(({ input }) => workspaces.setIcon(input.workspaceId, input.icon)),
      // @call server.app-remove-workspace Remove workspace
      remove: t.procedure
        .input(workspaceIdParams)
        .output(z.void())
        .mutation(({ input }) => app.removeWorkspace(input.workspaceId)),
    }),
  });
}

type KernelRouter = ReturnType<typeof buildKernelRouter>;

export function createKernelRouter(deps: KernelRouterDeps): KernelRouter {
  return buildKernelRouter(deps);
}
