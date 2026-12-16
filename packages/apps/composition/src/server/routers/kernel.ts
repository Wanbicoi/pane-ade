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
      list: t.procedure
        .meta({
          description:
            "Lists the panes of one surface with their ids, types, configs and surfaceId. A floating window is a surface whose id starts f_.",
        })
        .input(paneListParams)
        .query(async ({ input }) => {
          const surfaceId = input?.surfaceId ?? (await workspaces.getActiveId());
          return surfaceId ? layout.listPanes(surfaceId) : [];
        }),
      // @call server.app-create-pane Create pane
      create: t.procedure
        .meta({
          description:
            "Creates a pane and returns it. Unless activate is false it becomes the active tab of its stack, which switches what the user sees. With floating true it opens in a new floating window.",
        })
        .input(paneCreateParams)
        .mutation(({ input }) =>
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
        .meta({
          description:
            "Replaces a pane's config and returns the pane, or null when it does not exist.",
        })
        .input(paneUpdateParams)
        .mutation(({ input }) => app.updatePane(input.paneId, { config: input.config })),
      // @call server.app-close-pane Close pane
      close: t.procedure
        .meta({
          description:
            "Closes a pane: any live process of it is killed and its state is lost. Returns false when the pane does not exist and refuses a pane whose type cannot close. A floating window is deleted when its last pane closes.",
        })
        .input(paneCloseParams)
        .output(z.boolean())
        .mutation(({ input }) => app.closePane(input.paneId, { activate: input.activate })),
      // @call server.app-close-all-panes Close all panes, or one surface's
      closeAll: t.procedure
        .meta({
          description:
            "Closes every closable pane of one surface, or of every workspace, killing their processes, and returns how many closed.",
        })
        .input(paneCloseAllParams)
        .output(z.number())
        .mutation(({ input }) => app.closeAllPanes(input.surfaceId)),
      // @call server.app-split-pane Split pane
      split: t.procedure
        .meta({
          description:
            "Opens a new pane in a new stack beside paneId and returns it; type and config default to paneId's. The new pane shows at once.",
        })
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
      addTab: t.procedure
        .meta({
          description:
            "Opens a new pane as a tab right after paneId, in that pane's surface, and returns it; type and config default to paneId's. Unless activate is false it becomes the active tab, which switches what the user sees.",
        })
        .input(paneAddTabParams)
        .mutation(({ input }) =>
          app.addTab(input.paneId, {
            type: input.type,
            config: input.config,
            activate: input.activate,
          }),
        ),
      // @call server.app-activate-pane Activate pane
      activate: t.procedure
        .meta({
          description:
            "Makes a pane the active tab of its stack, which switches what the user sees. Does not move keyboard focus or switch workspace.",
        })
        .input(paneIdParams)
        .output(z.boolean())
        .mutation(({ input }) => app.activatePane(input.paneId)),
      // @call layout.view-set Store a pane's view state
      setView: t.procedure
        .meta({
          description:
            "Stores a pane's view state, such as a scroll position, and pushes it to every browser showing the pane. Ignored for a pane that does not exist.",
        })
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
        .meta({
          description:
            "Shifts a pane's tab, or a layout tab around it, one place within its stack's strip.",
        })
        .input(paneMoveTabParams)
        .output(z.boolean())
        .mutation(({ input }) => app.moveTab(input.paneId, input.delta, input.layoutTabId)),
      // @call server.app-set-stack-header Set stack header
      setStackHeader: t.procedure
        .meta({
          description:
            "Sets which side of a pane's stack the tab strip sits on, or clears the override.",
        })
        .input(paneSetStackHeaderParams)
        .output(z.boolean())
        .mutation(({ input }) => app.setStackHeader(input.paneId, input.header)),
      // @call server.app-unnest-pane Unnest the layout tab around a pane
      unnest: t.procedure
        .meta({
          description:
            "Replaces the innermost layout tab around a pane by the panes it holds, as separate tabs of the stack.",
        })
        .input(paneIdParams)
        .output(z.boolean())
        .mutation(({ input }) => app.unnestPane(input.paneId)),
      // @call server.app-rename-pane Name a pane itself
      rename: t.procedure
        .meta({
          description:
            "Names a pane, or removes its name. The name follows the pane when it moves.",
        })
        .input(paneRenameParams)
        .output(z.boolean())
        .mutation(({ input }) => app.renamePane(input.paneId, input.title ?? undefined)),
      // @call server.app-rename-tab Name a pane's own tab
      renameTab: t.procedure
        .meta({
          description:
            "Names a pane's tab, or removes the name. The name belongs to the tab, not the pane.",
        })
        .input(paneRenameTabParams)
        .output(z.boolean())
        .mutation(({ input }) => app.renameTab(input.paneId, input.title ?? undefined)),
      // @call server.app-rename-layout-tab Name the layout tab around a pane
      renameLayoutTab: t.procedure
        .meta({ description: "Names the innermost layout tab around a pane, or removes the name." })
        .input(paneRenameLayoutTabParams)
        .output(z.boolean())
        .mutation(({ input }) => app.renameLayoutTab(input.paneId, input.title)),
      // @call server.app-move-pane-to-dock Move pane to the dock
      moveToDock: t.procedure
        .meta({
          description:
            "Moves a pane onto a dock side, keeping its state, and creates the side's stack when it is empty.",
        })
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
        .meta({
          description:
            "Moves a pane, or the layout tab named by layoutTabId, into a new floating window with the default geometry, keeping its state. pane.move or pane.moveToWorkspace takes it out again.",
        })
        .input(paneMoveToFloatParams)
        .output(z.boolean())
        .mutation(({ input }) => app.movePaneToFloat(input.paneId, input.layoutTabId)),
      // @call server.app-move-pane-to-workspace Move a dock or float pane into a workspace
      moveToWorkspace: t.procedure
        .meta({
          description:
            "Moves a dock or floating-window pane, or a layout tab, into a workspace, keeping its state. A lone dock pane moves only into a workspace with no panes. Returns false when nothing moved.",
        })
        .input(paneMoveToWorkspaceParams)
        .output(z.boolean())
        .mutation(({ input }) =>
          app.movePaneToWorkspace(input.paneId, input.workspaceId, input.layoutTabId),
        ),
      // @call server.app-move-pane Move pane
      move: t.procedure
        .meta({
          description:
            "Moves a pane to a drop zone of targetId, on any surface, keeping its state; closing and reopening would lose it. Unless activate is false it becomes the active tab of its stack, which switches what the user sees. A floating window is deleted when its last pane leaves.",
        })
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
      reset: t.procedure
        .meta({
          description:
            "Closes every dock pane, killing its process, and seeds the dock again from config.",
        })
        .output(z.void())
        .mutation(() => app.resetDock()),
      // @call server.app-set-dock-size Store a dock side size
      setSize: t.procedure
        .meta({
          description:
            "Stores the size of a dock side. Returns false when it already has that size.",
        })
        .input(dockSetSizeParams)
        .output(z.boolean())
        .mutation(({ input }) => app.setDockSize(input.side, input.size)),
      // @call server.app-set-dock-collapsed Collapse or expand a dock side
      setCollapsed: t.procedure
        .meta({
          description: "Collapses or expands one dock side. Returns false when nothing changed.",
        })
        .input(dockSetCollapsedParams)
        .output(z.boolean())
        .mutation(({ input }) => app.setDockCollapsed(input.side, input.collapsed)),
      // @call server.app-toggle-dock-collapse Collapse or expand the whole dock
      toggleCollapse: t.procedure
        .meta({
          description:
            "Collapses every collapsible dock side, or expands them all when all are collapsed. Returns false when nothing changed.",
        })
        .output(z.boolean())
        .mutation(() => app.toggleDockCollapse()),
    }),
    float: t.router({
      // @call server.app-set-float-geometry Place a float; the clamped surface comes back
      setGeometry: t.procedure
        .meta({
          description:
            "Places and sizes a floating window. The server clamps the numbers and returns the stored geometry.",
        })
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
        .meta({ description: "Puts a floating window on top of the others and returns it." })
        .input(floatRaiseParams)
        .output(floatSurfaceSchema)
        .mutation(({ input }) => app.raiseFloat(input.surfaceId)),
      // @call server.app-close-all-floats Close every float pane and delete the floats that cannot be read
      closeAll: t.procedure
        .meta({
          description:
            "Closes the panes of every floating window, killing their processes, which deletes the windows; a window whose tree cannot be read is deleted with its panes. Returns how many panes closed.",
        })
        .output(z.number())
        .mutation(() => app.closeAllFloats()),
    }),
    file: t.router({
      // @call workspace.watch-files Watch the files a pane shows
      watch: t.procedure
        .meta({
          description:
            "Sets the files a pane shows in a workspace, replacing its earlier list, so the pane is told when they change. The watch runs on the workspace's host.",
        })
        .input(fileWatchParams)
        .output(z.void())
        .mutation(async ({ input }) => {
          await fileWatcher.setPane(input.paneId, input.workspaceId, input.paths);
        }),
    }),
    surface: t.router({
      // @call layout.surface-get Read a surface
      get: t.procedure
        .meta({
          description:
            "Reads a surface, a workspace, dock side or floating window, with its layout tree.",
        })
        .input(surfaceGetParams)
        .query(({ input }) => surfaces.get(input.surfaceId)),
      // @call server.app-set-surface Set a surface's tree
      set: t.procedure
        .meta({
          description:
            "Replaces a surface's whole layout tree. Prefer the pane procedures; a pane of another surface cannot be named here.",
        })
        .input(surfaceSetParams)
        .output(z.void())
        .mutation(({ input }) => app.setSurface(input.surfaceId, input.root)),
    }),
    layout: t.router({
      // @call server.app-reset-surface Reset a workspace's unreadable layout
      reset: t.procedure
        .meta({
          description:
            "Clears a surface's stored layout tree when it cannot be read, so it starts empty. Given a floating window's f_ id as workspaceId, it deletes the window with its panes.",
        })
        .input(workspaceIdParams)
        .output(z.void())
        .mutation(({ input }) => app.resetSurface(input.workspaceId)),
    }),
    mobile: t.router({
      // @call layout.service-mobile-action Change a workspace's mobile view for every phone
      update: t.procedure
        .meta({
          description:
            "Shows a pane, or steps back or forward, in a workspace's mobile view, on every phone showing it.",
        })
        .input(mobileUpdateParams)
        .output(z.void())
        .mutation(({ input }) => layout.applyMobileAction(input.workspaceId, input.action)),
    }),
    workspace: t.router({
      // @call workspace.list List workspaces
      list: t.procedure
        .meta({ description: "Lists the workspaces." })
        .query(() => workspaces.list()),
      // @call workspace.get-active-id Read the workspace the user has open
      active: t.procedure
        .meta({ description: "Returns the id of the workspace the user has open, or null." })
        .query(() => workspaces.getActiveId()),
      // @call workspace.recent List removed workspaces to add again
      recent: t.procedure
        .meta({
          description:
            "Lists the folders of removed workspaces on a host, newest first, that still exist.",
        })
        .input(workspaceRecentParams)
        .query(({ input }) => workspaces.recent(input.host)),
      // @call workspace.list-dirs Complete a typed folder path
      listDirs: t.procedure
        .meta({
          description:
            "Completes a typed folder path with the folder names under it on a host. Runs with the user's permissions on that host.",
        })
        .input(workspaceListDirsParams)
        .query(({ input }) => workspaces.listDirs(input.path, input.host)),
      // @call server.app-add-workspace Add workspace
      create: t.procedure
        .meta({
          description:
            "Adds a workspace for a folder with an empty layout and returns it; a folder that already has one returns that. Does not switch to it.",
        })
        .input(workspaceCreateParams)
        .mutation(({ input }) => app.addWorkspace(input.path, input.host)),
      // @call server.app-activate-workspace Activate workspace
      activate: t.procedure
        .meta({ description: "Switches the open workspace, which changes what the user sees." })
        .input(workspaceIdParams)
        .output(z.void())
        .mutation(({ input }) => app.activateWorkspace(input.workspaceId)),
      // @call workspace.rename Rename workspace
      rename: t.procedure
        .meta({ description: "Names a workspace, or gives it back its folder name." })
        .input(workspaceRenameParams)
        .mutation(({ input }) => workspaces.rename(input.workspaceId, input.name)),
      // @call workspace.set-icon Give the workspace its bar icon
      setIcon: t.procedure
        .meta({ description: "Sets the icon a workspace shows on the bar." })
        .input(workspaceSetIconParams)
        .mutation(({ input }) => workspaces.setIcon(input.workspaceId, input.icon)),
      // @call server.app-remove-workspace Remove workspace
      remove: t.procedure
        .meta({
          description:
            "Removes a workspace and closes its panes, killing their processes. The folder stays on disk.",
        })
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
