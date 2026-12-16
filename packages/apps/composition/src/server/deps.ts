import type {
  ColorSchemeMode,
  DockSide,
  FloatGeometry,
  FloatSurface,
  LayoutDir,
  LayoutNode,
  Pane,
  PaneAdeConfig,
  PaneDropZone,
  StackHeader,
  Workspace,
} from "@pane-ade/core";
import type { DuplicateInput, LayoutService, SurfaceService, ViewStore } from "@pane-ade/layout";
import type { DoctorFacts, PanePackageEntry } from "@pane-ade/protocol";
import type {
  PaneContext,
  PaneRestartResult,
  PaneStartOptions,
  PaneStartResult,
} from "@pane-ade/sdk";
import type { ServiceRegistry } from "@pane-ade/sdk/server";
import type { FileWatcher, WorkspaceService } from "@pane-ade/workspace";
import type { Composition } from "./composition.ts";

// @unit composition.trpc-app Application surface the tRPC router calls into
// Structural only: `apps/server` passes its `Application` when it
// mounts the router, so this file never imports an app and `composition-no-runnable-apps`
// stays green. Method-shorthand keeps the signatures bivariant on purpose.
export interface TrpcApp {
  createPane(input: {
    surfaceId?: string;
    type: string;
    config?: unknown;
    floating?: boolean;
    activate?: boolean;
    openedBy?: string;
    drop?: { targetId: string; zone: PaneDropZone; targetTabId?: string; surfaceEdge?: boolean };
  }): Promise<Pane>;
  updatePane(paneId: string, patch: { config?: unknown }): Promise<Pane | null>;
  closePane(paneId: string, options?: { activate?: string | undefined }): Promise<boolean>;
  closeAllPanes(surfaceId?: string): Promise<number>;
  splitPane(
    paneId: string,
    dir: LayoutDir,
    input?: DuplicateInput,
    within?: string,
  ): Promise<Pane | null>;
  addTab(paneId: string, input?: DuplicateInput): Promise<Pane | null>;
  activatePane(paneId: string): Promise<boolean>;
  moveTab(paneId: string, delta: 1 | -1, layoutTabId?: string): Promise<boolean>;
  setStackHeader(paneId: string, header: StackHeader | null): Promise<boolean>;
  unnestPane(paneId: string): Promise<boolean>;
  renamePane(paneId: string, title: string | undefined): Promise<boolean>;
  renameTab(paneId: string, title: string | undefined): Promise<boolean>;
  renameLayoutTab(paneId: string, title: string | null): Promise<boolean>;
  movePane(
    paneId: string,
    targetId: string,
    zone: PaneDropZone,
    options?: {
      activate?: boolean;
      layoutTabId?: string;
      targetTabId?: string;
      wholeStack?: boolean;
      surfaceEdge?: boolean;
    },
  ): Promise<boolean>;
  movePaneToDock(
    paneId: string,
    side: DockSide,
    options?: { layoutTabId?: string; wholeStack?: boolean },
  ): Promise<boolean>;
  movePaneToWorkspace(paneId: string, workspaceId: string, layoutTabId?: string): Promise<boolean>;
  movePaneToFloat(paneId: string, layoutTabId?: string): Promise<boolean>;
  setFloatGeometry(surfaceId: string, geometry: FloatGeometry): Promise<FloatSurface>;
  raiseFloat(surfaceId: string): Promise<FloatSurface>;
  closeAllFloats(): Promise<number>;
  setSurface(surfaceId: string, root: LayoutNode | null): Promise<void>;
  resetSurface(surfaceId: string): Promise<void>;
  addWorkspace(path: string, host?: string): Promise<Workspace>;
  activateWorkspace(workspaceId: string): Promise<void>;
  resetDock(): Promise<void>;
  setDockSize(side: DockSide, size: number): Promise<boolean>;
  setDockCollapsed(side: DockSide, collapsed: boolean): Promise<boolean>;
  toggleDockCollapse(): Promise<boolean>;
  removeWorkspace(workspaceId: string): Promise<void>;
  startPane(
    paneId: string,
    opts: PaneStartOptions,
    context?: PaneContext,
  ): Promise<PaneStartResult | undefined>;
  restartPane(paneId: string, context?: PaneContext): Promise<PaneRestartResult | undefined>;
}

// @unit composition.trpc-deps Services the tRPC router reads directly
// Kernel fields are typed. Pane services are not here: a pane's
// router asks for them by key through the scoped access it is handed, so adding
// a pane never edits this file.
export interface AppRouterDeps {
  layout: Pick<LayoutService, "listPanes" | "getPane" | "applyMobileAction">;
  surfaces: Pick<SurfaceService, "get">;
  /** Holds each pane's view state; changes leave as the `state.view` push. */
  views: Pick<ViewStore, "set">;
  workspaces: Pick<
    WorkspaceService,
    "list" | "get" | "getActiveId" | "recent" | "rename" | "setIcon" | "listDirs"
  >;
  fileWatcher: Pick<FileWatcher, "setPane">;
  config: PaneAdeConfig;
  broadcast: (method: string, params: unknown) => void;
  app: TrpcApp;
  composition: Pick<Composition, "catalog">;
  paneReport: () => readonly PanePackageEntry[];
  doctorFacts: () => Promise<DoctorFacts>;
  /** Run a server method of the user pane that owns `paneType`; rejects when none does. */
  callUserPane: (paneType: string, method: string, params: unknown) => Promise<unknown>;
  /** Rebuild the user pane `id`'s client and restart its server; returns what went wrong, if anything. */
  reloadUserPane: (id: string) => Promise<readonly string[]>;
  safeMode: boolean;
  /** The version this one replaced in an upgrade, or null on a first install or downgrade. */
  upgradedFrom: string | null;
  setColorScheme: (mode: ColorSchemeMode) => Promise<void>;
  registry: ServiceRegistry;
}
