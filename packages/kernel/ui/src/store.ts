import {
  type ColorScheme,
  colorSchemeModeOf,
  findLayoutTab,
  paneSurfaceKind,
  panesOf,
  resolveColorScheme,
  type StackNode,
  stacksOf,
  tabKey,
  tabPanes,
} from "@pane-ade/core";
import type { MobileView } from "@pane-ade/core/mobile-view";
import type { ConfigPush, LayoutError, PaneViewState, Snapshot } from "@pane-ade/protocol";
import type { StoreApi } from "zustand";
import { createStore } from "zustand/vanilla";
import { dockSides, floatSurfaces, maximizableRoots } from "./surfaces.ts";
import type {
  ArrangeMode,
  LayoutNode,
  Pane,
  PaneDrag,
  RuntimeConfig,
  Surface,
  Workspace,
} from "./types.ts";

/** Which shell renders: the tiled desktop, or the mobile view that shows one pane at a time. */
export type ShellMode = "desktop" | "mobile";

/** What this device keeps for itself: the layout it pinned and the workspace its phone view looks at. */
export interface MobileDevice {
  /** A layout the user pinned; without it the viewport width decides. */
  override?: ShellMode;
  /** The workspace the mobile view shows; the active workspace until the phone picks one. */
  workspaceId: string | null;
}

export interface PaneViewValue {
  view: PaneViewState["view"];
  restoredAt?: number;
}

export interface ClientState {
  connected: boolean;
  rev: number;
  workspaces: Workspace[];
  activeWorkspaceId: string | null;
  /** The panes of the active workspace's surface. */
  panes: Pane[];
  /**
   * The panes that belong to no workspace: every dock surface's in the dock's priority order,
   * then every float surface's back to front.
   */
  surfacePanes: Pane[];
  /** The panes of each workspace's surface by workspace id, the active workspace's too. */
  panesByWorkspace: Record<string, Pane[]>;
  /** Every surface by id: each workspace's, each dock side's and each float's. */
  surfaces: Record<string, Surface>;
  /**
   * The surface whose stored layout cannot be read, with the reason. Present
   * only while a bad row is unrecovered; the shell offers a reset for it.
   */
  layoutError: LayoutError | null;
  views: Record<string, PaneViewValue | undefined>;
  focusedPaneId: string | null;
  /**
   * The last focused pane other than the search palette. Commands launched from the palette run
   * while it holds focus, so they act on this one instead.
   */
  lastWorkFocusId: string | null;
  /**
   * The thing shown over the whole window: a pane (its header maximize) or a layout tab (its
   * tab-strip maximize, which keeps every pane and nested layout inside that tab).
   */
  maximizedId: string | null;

  config: RuntimeConfig | null;
  customCss: boolean;
  customCssRev: number;
  themePreview: string | null;
  customCssSettledRev: number | null;
  systemDark: boolean;
  colorScheme: ColorScheme;
  /** The chords typed so far in a pending keymap sequence, the leader first; "" when idle. */
  pendingSequence: string;
  showKeymapHelp: boolean;
  /** The workspace whose mobile view has its all-panes list open, if any; the `mobile.allPanes` command opens it. */
  allPanesOf: string | null;
  layoutResizing: boolean;
  paneDrag: PaneDrag | null;
  /** The layout guide that draws every zone a pane or group can land on. */
  arrangeMode: ArrangeMode;
  /**
   * `layout.stack.showSingleTab` for this page load: a command flips it and a reload returns to
   * the configured value. Null follows the config.
   */
  showSingleTabOverride: boolean | null;
  shellMode: ShellMode;
  /** Every workspace's mobile view, by workspace id, as the server holds it. */
  mobileViews: Record<string, MobileView>;
  /** This device's own mobile settings; the views above are shared. */
  mobileDevice: MobileDevice;

  setConnected: (connected: boolean) => void;
  viewportNarrow: boolean;
  setViewportNarrow: (narrow: boolean) => void;
  /** Replace this device's mobile settings (hydration, a pin, a workspace pick). */
  setMobileDevice: (device: MobileDevice) => void;
  /** Record a workspace's mobile view as the server sent it. */
  applyMobileView: (workspaceId: string, view: MobileView, rev: number) => void;
  applyConfig: (config: ConfigPush) => void;
  applySnapshot: (snapshot: Snapshot) => void;
  /** Replace the panes of one surface. */
  applyPanes: (surfaceId: string, panes: Pane[], rev: number) => void;
  seedWorkspacePanes: (workspaceId: string, panes: Pane[]) => void;
  /** Replace one surface; `error` says its stored layout was unreadable. */
  applySurface: (surface: Surface, rev: number, error?: LayoutError) => void;
  applySurfaceRemoved: (id: string, rev: number) => void;
  setView: (paneId: string, value: PaneViewValue) => void;
  bumpCustomCss: () => void;
  setThemePreview: (name: string | null) => void;
  setSystemDark: (dark: boolean) => void;
  setCustomCss: (present: boolean) => void;
  markCustomCssSettled: (rev: number) => void;
  focus: (paneId: string | null) => void;
  setPendingSequence: (sequence: string) => void;
  setShowKeymapHelp: (show: boolean) => void;
  setAllPanesOf: (workspaceId: string | null) => void;
  toggleMax: (id: string) => void;
  clearMax: () => void;
  setLayoutResizing: (resizing: boolean) => void;
  setPaneDrag: (drag: PaneDrag | null) => void;
  setArrangeMode: (mode: ArrangeMode) => void;
  setShowSingleTabOverride: (show: boolean | null) => void;
}

// The panes outside the workspaces: the dock's follow the priority order of the sides that hold
// them, then the floats' follow their windows back to front.
function orderDockPanes(surfaces: Readonly<Record<string, Surface>>, panes: Pane[]): Pane[] {
  return [...dockSides({ surfaces }), ...floatSurfaces({ surfaces })].flatMap((surface) =>
    panes.filter((pane) => pane.surfaceId === surface.id),
  );
}

// A pane that sits on a float surface.
function onFloat(surfaces: Readonly<Record<string, Surface>>, pane: Pane): boolean {
  return paneSurfaceKind(surfaces, pane) === "float";
}

// Sort the panes of every surface: the dock's and the floats' together, each workspace's under its own id.
function groupPanes(
  surfaces: Readonly<Record<string, Surface>>,
  panes: readonly Pane[],
): { dock: Pane[]; byWorkspace: Record<string, Pane[]> } {
  const dock: Pane[] = [];
  const byWorkspace: Record<string, Pane[]> = {};
  for (const pane of panes) {
    const kind = paneSurfaceKind(surfaces, pane);
    if (kind === "dock" || kind === "float") dock.push(pane);
    else if (kind === "workspace") {
      byWorkspace[pane.surfaceId] = [...(byWorkspace[pane.surfaceId] ?? []), pane];
    }
  }
  return { dock: orderDockPanes(surfaces, dock), byWorkspace };
}

function withoutRemovedViews(
  views: ClientState["views"],
  previous: readonly Pane[],
  next: readonly Pane[],
): ClientState["views"] {
  const kept = new Set(next.map((pane) => pane.id));
  const gone = previous.filter((pane) => !kept.has(pane.id) && pane.id in views);
  if (gone.length === 0) return views;
  const rest = { ...views };
  for (const pane of gone) delete rest[pane.id];
  return rest;
}

/** The type of the palette pane; it takes focus while a command runs, so it is never a command's target. */
export const SEARCH_PANE_TYPE = "search";

function rememberWork(
  state: Pick<ClientState, "panes" | "surfacePanes" | "lastWorkFocusId">,
  focusedPaneId: string | null,
): string | null {
  if (focusedPaneId === null) return state.lastWorkFocusId;
  const pane =
    state.panes.find((candidate) => candidate.id === focusedPaneId) ??
    state.surfacePanes.find((candidate) => candidate.id === focusedPaneId);
  return pane && pane.type !== SEARCH_PANE_TYPE ? pane.id : state.lastWorkFocusId;
}

// @unit ui.resolve-shell-mode Derive the shell mode: a pinned mode wins, else a phone-sized touch viewport decides
// The one place the mode is written, so the pin and the viewport cannot disagree.
function withShellMode(state: ClientState, patch: Partial<ClientState>): Partial<ClientState> {
  const next = { ...state, ...patch };
  const shellMode: ShellMode =
    next.mobileDevice.override ?? (next.viewportNarrow ? "mobile" : "desktop");
  return { ...patch, ...(shellMode === state.shellMode ? {} : { shellMode }) };
}

// @unit ui.create-store Create one shell store
// The client runtime owns one store per shell; nothing creates it at
// import time. Panes read it through `useClientState`/`clientState`, not
// through the store object.
export function createUiStore(): StoreApi<ClientState> {
  return createStore<ClientState>()((set) => ({
    connected: false,
    rev: 0,
    workspaces: [],
    activeWorkspaceId: null,
    panes: [],
    surfacePanes: [],
    panesByWorkspace: {},
    surfaces: {},
    layoutError: null,
    views: {},
    focusedPaneId: null,
    lastWorkFocusId: null,
    maximizedId: null,

    config: null,
    customCss: false,
    customCssRev: 0,
    themePreview: null,
    customCssSettledRev: null,
    systemDark: false,
    colorScheme: "light",
    pendingSequence: "",
    showKeymapHelp: false,
    allPanesOf: null,
    layoutResizing: false,
    paneDrag: null,
    arrangeMode: "off",
    showSingleTabOverride: null,
    shellMode: "desktop",
    viewportNarrow: false,
    mobileViews: {},
    mobileDevice: { workspaceId: null },

    setConnected: (connected) => set({ connected }),

    setViewportNarrow: (viewportNarrow) =>
      set((state) =>
        viewportNarrow === state.viewportNarrow ? state : withShellMode(state, { viewportNarrow }),
      ),

    setMobileDevice: (mobileDevice) => set((state) => withShellMode(state, { mobileDevice })),

    applyMobileView: (workspaceId, view, rev) =>
      set((state) =>
        isStale(state.rev, rev)
          ? state
          : { rev, mobileViews: { ...state.mobileViews, [workspaceId]: view } },
      ),

    // A new scheme is a new stylesheet, so it bumps the revision like a changed file.
    applyConfig: (payload) =>
      set((state) => {
        const colorScheme = resolveColorScheme(
          colorSchemeModeOf(payload.sections.ui),
          state.systemDark,
        );
        const changed = payload.customCss !== state.customCss || colorScheme !== state.colorScheme;
        return {
          config: { keymap: payload.keymap, sections: payload.sections },
          customCss: payload.customCss,
          colorScheme,
          customCssRev: changed ? state.customCssRev + 1 : state.customCssRev,
        };
      }),

    setSystemDark: (systemDark) =>
      set((state) => {
        if (systemDark === state.systemDark) return state;
        const colorScheme = resolveColorScheme(
          colorSchemeModeOf(state.config?.sections.ui),
          systemDark,
        );
        return {
          systemDark,
          colorScheme,
          customCssRev:
            colorScheme === state.colorScheme ? state.customCssRev : state.customCssRev + 1,
        };
      }),

    applySnapshot: (snapshot) =>
      set((state) => {
        const grouped = groupPanes(snapshot.surfaces, snapshot.panes);
        const panes = snapshot.activeWorkspaceId
          ? (grouped.byWorkspace[snapshot.activeWorkspaceId] ?? [])
          : [];
        const maximizedId =
          state.maximizedId !== null &&
          snapshot.activeWorkspaceId === state.activeWorkspaceId &&
          isMaximizable(
            state.maximizedId,
            [...panes, ...grouped.dock],
            snapshot.surfaces,
            maximizableRoots(snapshot, snapshot.activeWorkspaceId),
          )
            ? state.maximizedId
            : null;
        return {
          rev: snapshot.rev,
          workspaces: snapshot.workspaces,
          activeWorkspaceId: snapshot.activeWorkspaceId,
          panes,
          surfacePanes: grouped.dock,
          panesByWorkspace: {
            ...state.panesByWorkspace,
            ...grouped.byWorkspace,
            ...(snapshot.activeWorkspaceId ? { [snapshot.activeWorkspaceId]: panes } : {}),
          },
          surfaces: snapshot.surfaces,
          layoutError: snapshot.layoutError ?? null,
          mobileViews: snapshot.mobile ?? {},
          maximizedId,
        };
      }),

    // A dock surface's panes replace that side's share of `surfacePanes`. Any other surface is a
    // workspace's: its panes replace its entry and, when it is the active one, `panes`.
    applyPanes: (surfaceId, panes, rev) =>
      set((state) => {
        if (isStale(state.rev, rev)) return state;
        const kind = state.surfaces[surfaceId]?.kind;
        if (kind === "dock" || kind === "float") {
          const surfacePanes = orderDockPanes(state.surfaces, [
            ...state.surfacePanes.filter((pane) => pane.surfaceId !== surfaceId),
            ...panes,
          ]);
          return {
            rev,
            surfacePanes,
            views: withoutRemovedViews(state.views, state.surfacePanes, surfacePanes),
            maximizedId: stillMaximizable({ ...state, surfacePanes }) ? state.maximizedId : null,
          };
        }
        const panesByWorkspace = { ...state.panesByWorkspace, [surfaceId]: panes };
        const views = withoutRemovedViews(
          state.views,
          state.panesByWorkspace[surfaceId] ?? [],
          panes,
        );
        if (state.activeWorkspaceId !== surfaceId) {
          return { rev, panesByWorkspace, views };
        }
        const previousIds = new Set(state.panes.map((pane) => pane.id));
        // Panes added inside the maximized group keep the maximize; any other new pane restores it.
        const region = maximizedRegion(
          state.maximizedId,
          maximizableRoots(state, state.activeWorkspaceId),
        );
        const addedOutside = panes.some(
          (pane) => !previousIds.has(pane.id) && !region.includes(pane.id),
        );
        const maximizedId =
          !addedOutside && stillMaximizable({ ...state, panes }) ? state.maximizedId : null;
        return {
          rev,
          panes,
          panesByWorkspace,
          maximizedId,
          views,
        };
      }),

    seedWorkspacePanes: (workspaceId, panes) =>
      set((state) =>
        workspaceId in state.panesByWorkspace
          ? state
          : {
              panesByWorkspace: { ...state.panesByWorkspace, [workspaceId]: panes },
            },
      ),

    applySurface: (surface, rev, error) =>
      set((state) => {
        if (isStale(state.rev, rev)) return state;
        const surfaces = { ...state.surfaces, [surface.id]: surface };
        // A float joins the order its panes are listed in: a raise changes it.
        const surfacePanes =
          surface.kind === "float"
            ? orderDockPanes(surfaces, state.surfacePanes)
            : state.surfacePanes;
        return {
          rev,
          surfaces,
          surfacePanes,
          // The maximize follows its tab group through the new tree, and ends with the group.
          maximizedId: maximizedAfterSurface(state, surfaces),
          // NOTE: A projection is only sent for a readable row (or the error that
          // stopped it), so a push for this workspace without an error means
          // the row was reset or rewritten and the banner goes away.
          layoutError:
            error ?? (state.layoutError?.surfaceId === surface.id ? null : state.layoutError),
        };
      }),

    applySurfaceRemoved: (id, rev) =>
      set((state) => {
        if (isStale(state.rev, rev)) return state;
        const surfaces = Object.fromEntries(
          Object.entries(state.surfaces).filter(([key]) => key !== id),
        );
        const panesByWorkspace = Object.fromEntries(
          Object.entries(state.panesByWorkspace).filter(([key]) => key !== id),
        );
        const surfacePanes = state.surfacePanes.filter((pane) => pane.surfaceId !== id);
        return {
          rev,
          surfaces,
          surfacePanes,
          views: withoutRemovedViews(state.views, state.surfacePanes, surfacePanes),
          panesByWorkspace,
          maximizedId: stillMaximizable({ ...state, surfaces, surfacePanes })
            ? state.maximizedId
            : null,
          layoutError: state.layoutError?.surfaceId === id ? null : state.layoutError,
        };
      }),

    setView: (paneId, value) =>
      set((state) => {
        const held = state.views[paneId];
        if (held && JSON.stringify(held) === JSON.stringify(value)) return state;
        return { views: { ...state.views, [paneId]: value } };
      }),

    setThemePreview: (name) =>
      set((state) =>
        name === state.themePreview
          ? state
          : { themePreview: name, customCssRev: state.customCssRev + 1 },
      ),

    bumpCustomCss: () => set((state) => ({ customCssRev: state.customCssRev + 1 })),

    setCustomCss: (present) =>
      set((state) => ({ customCss: present, customCssRev: state.customCssRev + 1 })),

    markCustomCssSettled: (rev) =>
      set((state) =>
        state.customCssSettledRev === null || rev > state.customCssSettledRev
          ? { customCssSettledRev: rev }
          : state,
      ),

    focus: (focusedPaneId) =>
      set((state) => {
        return {
          focusedPaneId,
          lastWorkFocusId: rememberWork(state, focusedPaneId),
          maximizedId: focusMaximized(state, focusedPaneId),
        };
      }),

    setPendingSequence: (pendingSequence) => set({ pendingSequence }),
    setShowKeymapHelp: (showKeymapHelp) => set({ showKeymapHelp }),
    setAllPanesOf: (allPanesOf) => set({ allPanesOf }),
    // A pane id focuses that pane; a layout tab id maximizes the tab and leaves focus where it is.
    toggleMax: (id) =>
      set((state) => {
        const pane = [...state.panes, ...state.surfacePanes].find(
          (candidate) => candidate.id === id,
        );
        if (pane && onFloat(state.surfaces, pane)) return state;
        const roots = maximizableRoots(state, state.activeWorkspaceId);
        if (!pane && findLayoutTab(roots, id) === undefined) return state;
        const maximizing = state.maximizedId !== id;
        return {
          ...(pane ? { focusedPaneId: id } : {}),
          maximizedId: maximizing ? id : null,
          // The guide covers the window as a maximized view does: one gives way to the other.
          ...(maximizing ? { arrangeMode: "off" as const } : {}),
        };
      }),

    clearMax: () => set({ maximizedId: null }),

    setLayoutResizing: (layoutResizing) => set({ layoutResizing }),

    setPaneDrag: (paneDrag) => set({ paneDrag }),

    // Arrange covers the window, so what is maximized would sit over the guide.
    setArrangeMode: (arrangeMode) =>
      set(arrangeMode === "off" ? { arrangeMode } : { arrangeMode, maximizedId: null }),

    setShowSingleTabOverride: (showSingleTabOverride) => set({ showSingleTabOverride }),
  }));
}

function isStale(applied: number, incoming: number): boolean {
  return incoming <= applied;
}

// Nothing is maximized, or what is still names something the shell shows.
function stillMaximizable(
  state: Pick<
    ClientState,
    "maximizedId" | "panes" | "surfacePanes" | "surfaces" | "activeWorkspaceId"
  >,
): boolean {
  return (
    state.maximizedId === null ||
    isMaximizable(
      state.maximizedId,
      [...state.panes, ...state.surfacePanes],
      state.surfaces,
      maximizableRoots(state, state.activeWorkspaceId),
    )
  );
}

// A maximized id still names something shown: a pane that is not on a float, or a layout tab.
function isMaximizable(
  id: string,
  panes: ReadonlyArray<Pane>,
  surfaces: Readonly<Record<string, Surface>>,
  roots: ReadonlyArray<LayoutNode | null>,
): boolean {
  if (panes.some((pane) => pane.id === id && !onFloat(surfaces, pane))) return true;
  return findLayoutTab(roots, id) !== undefined;
}

// The maximize covers a tab group: the stack that holds the maximized key as one of its own tabs.
// Its strip's maximize button picked it, and the maximize follows whichever of its tabs is active.
function maximizedGroup(
  id: string,
  roots: ReadonlyArray<LayoutNode | null>,
): StackNode | undefined {
  return roots
    .flatMap((root) => stacksOf(root))
    .find((stack) => stack.tabs.some((tab) => tabKey(tab) === id));
}

// The panes the maximized group holds, nested layouts included. Empty for no maximize; the id
// alone when no group holds it (a pane with no tree yet).
function maximizedRegion(id: string | null, roots: ReadonlyArray<LayoutNode | null>): string[] {
  if (id === null) return [];
  const group = maximizedGroup(id, roots);
  return group ? panesOf(group) : [id];
}

// The maximized id once `paneId` gets focus: a pane of the maximized group keeps the maximize on
// the group's tab that holds it; a pane outside the group restores the layout.
function focusMaximized(state: ClientState, paneId: string | null): string | null {
  const { maximizedId } = state;
  if (maximizedId === null || maximizedId === paneId) return maximizedId;
  if (paneId === null) return null;
  const group = maximizedGroup(maximizedId, maximizableRoots(state, state.activeWorkspaceId));
  const tab = group?.tabs.find((candidate) => tabPanes(candidate).includes(paneId));
  return tab ? tabKey(tab) : null;
}

// The maximized id after a tree push. A new layout tab that wraps the maximized tab (a split of a
// maximized pane tab nests) takes the maximize; otherwise it follows its group's active tab, so a
// tab switch or a new tab in the group keeps the view. A key no group holds stays only while it
// names something shown.
function maximizedAfterSurface(
  state: ClientState,
  surfaces: Record<string, Surface>,
): string | null {
  const { maximizedId } = state;
  if (maximizedId === null) return null;
  const before = maximizableRoots(state, state.activeWorkspaceId);
  const after = maximizableRoots({ surfaces }, state.activeWorkspaceId);
  const wrapper = after
    .flatMap((root) => stacksOf(root))
    .map((stack) => stack.tabs.find((tab) => tabKey(tab) === stack.active))
    .find(
      (tab) =>
        tab !== undefined &&
        "layout" in tab &&
        findLayoutTab(before, tab.id) === undefined &&
        stacksOf(tab.layout).some((stack) =>
          stack.tabs.some((inner) => tabKey(inner) === maximizedId),
        ),
    );
  if (wrapper) return tabKey(wrapper);
  const group = maximizedGroup(maximizedId, after);
  if (group) return group.active;
  return stillMaximizable({ ...state, surfaces }) ? maximizedId : null;
}
