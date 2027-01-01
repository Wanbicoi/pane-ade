import { BUILTIN_CATALOG } from "@pane-ade/composition";
import { CLIENT_MANIFESTS } from "@pane-ade/composition/client";
import {
  dockSurfaceId,
  emptyDockSurfaces,
  type FloatSurface,
  panesOf,
  type Surface,
} from "@pane-ade/core";
import type { MobileView } from "@pane-ade/core/mobile-view";
import { type ClientRuntime, type Pane, type ShellMode, seedClientState } from "@pane-ade/ui";
import {
  type ArrangeMode,
  createClientRuntime,
  createUiClient,
  type DockSide,
  type DockSurface,
  type LayoutError,
  type LayoutNode,
  type PaneDrag,
} from "@pane-ade/ui/host";
import { fakeTrpc } from "@pane-ade/ui/test-support";
import { builtinManifest } from "../src/builtin.tsx";

/*
 * A fixed workspace the css-hooks doc renders against. It boots the same
 * runtime the browser does and seeds the store, so the markup in the doc is
 * what the shell really emits for these inputs.
 */

const NOW = 1_700_000_000_000;

const WORKSPACE = {
  id: "w1",
  name: "pane-ade",
  host: "local",
  path: "/home/user/pane-ade",
  icon: "folder-open",
  createdAt: NOW,
  updatedAt: NOW,
};

export function pane(id: string, type: string, config: unknown = {}): Pane {
  return {
    id,
    surfaceId: WORKSPACE.id,
    type,
    config,
    sort: 0,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

const KEYMAP = {
  leader: "ctrl+a",
  timeoutMs: 800,
  bindings: {
    "ctrl+a h": { command: "pane.focusLeft" },
    "ctrl+a z": { command: "pane.toggleMaximize", scope: "pane" },
  },
};

export function boot(): ClientRuntime {
  // NOTE: No server behind the docs: a pane that reads from it on start gets an empty answer.
  const client = createUiClient();
  client.trpc = fakeTrpc({ query: () => ({ stops: [], current: null }) }).client;
  return createClientRuntime(
    [builtinManifest, ...CLIENT_MANIFESTS],
    {},
    BUILTIN_CATALOG.commands.commands,
    client,
  );
}

/** One dock side a scenario fills; the sides it leaves out stay empty. */
export interface DockSideWorld {
  side: DockSide;
  root: LayoutNode | null;
  collapsed?: true;
}

/** One floating window a scenario opens: a float surface and the panes its tree holds. */
export interface FloatWorld {
  id: string;
  root: LayoutNode | null;
  panes: Pane[];
  dx?: number;
  dy?: number;
  width?: number;
  height?: number;
  z?: number;
}

export interface World {
  panes?: Pane[];
  layout?: LayoutNode | null;
  sections?: Record<string, unknown>;
  focused?: string | null;
  maximized?: string | null;
  connected?: boolean;
  showKeymapHelp?: boolean;
  /** The chords of a pending keymap sequence, the leader first; empty when idle. */
  pendingSequence?: string;
  workspace?: boolean;
  paneDrag?: PaneDrag | null;
  /** The arrange guide: on while a drag is on, or because the user asked for it. */
  arrangeMode?: ArrangeMode;
  /** The runtime flip of `layout.stack.showSingleTab`, over the configured value. */
  showSingleTabOverride?: boolean;
  /** The panes on the dock; each sits on the surface of the side whose tree holds it. */
  surfacePanes?: Pane[];
  /** The dock sides a scenario fills, in priority order. */
  dock?: DockSideWorld[];
  /** The floating windows, in stacking order; each pane sits on its window's surface. */
  floats?: FloatWorld[];
  layoutError?: LayoutError | null;
  /** Which shell renders; the mobile view shows the pane the workspace's view points at. */
  shellMode?: ShellMode;
  /** The workspace's mobile view, as the server holds it. */
  mobile?: MobileView;
}

/** A mobile view that shows the last of these panes, the earlier ones as recents. */
export function mobileHistory(...history: string[]): MobileView {
  return { history, index: history.length - 1 };
}

function dockSurfaces(sides: readonly DockSideWorld[]): DockSurface[] {
  return emptyDockSurfaces(sides.map((entry) => entry.side)).map((surface) => {
    const entry = sides.find((candidate) => candidate.side === surface.side);
    return entry
      ? { ...surface, root: entry.root, ...(entry.collapsed ? { collapsed: true as const } : {}) }
      : surface;
  });
}

// A dock pane sits on the side whose tree holds it, else on the first side.
function onItsSide(dockPane: Pane, surfaces: readonly DockSurface[]): Pane {
  const holder = surfaces.find((surface) => panesOf(surface.root).includes(dockPane.id));
  return { ...dockPane, surfaceId: holder?.id ?? dockSurfaceId("top") };
}

function floatSurfaces(floats: readonly FloatWorld[]): FloatSurface[] {
  return floats.map((entry, index) => ({
    id: entry.id,
    kind: "float" as const,
    root: entry.root,
    dx: entry.dx ?? 0,
    dy: entry.dy ?? 0,
    width: entry.width ?? 560,
    height: entry.height ?? 360,
    z: entry.z ?? index + 1,
  }));
}

export function seed(world: World): void {
  const withWorkspace = world.workspace ?? true;
  const dock = dockSurfaces(world.dock ?? []);
  const floats = world.floats ?? [];
  const surfaces: Surface[] = [
    ...(withWorkspace
      ? [{ id: WORKSPACE.id, kind: "workspace" as const, root: world.layout ?? null }]
      : []),
    ...dock,
    ...floatSurfaces(floats),
  ];
  const state = {
    connected: world.connected ?? true,
    workspaces: withWorkspace ? [WORKSPACE] : [],
    activeWorkspaceId: withWorkspace ? WORKSPACE.id : null,
    panes: [
      ...(world.panes ?? []),
      ...floats.flatMap((entry) => entry.panes.map((p) => ({ ...p, surfaceId: entry.id }))),
    ],
    surfaces: Object.fromEntries(surfaces.map((surface) => [surface.id, surface])),
    layoutError: world.layoutError ?? null,
    focusedPaneId: world.focused ?? null,
    maximizedId: world.maximized ?? null,
    config: { keymap: KEYMAP, sections: world.sections ?? {} },
    customCss: false,
    customCssSettledRev: 0,
    showKeymapHelp: world.showKeymapHelp ?? false,
    allPanesOf: null,
    pendingSequence: world.pendingSequence ?? "",
    paneDrag: world.paneDrag ?? null,
    arrangeMode: world.arrangeMode ?? "off",
    showSingleTabOverride: world.showSingleTabOverride ?? null,
    surfacePanes: (world.surfacePanes ?? []).map((dockPane) => onItsSide(dockPane, dock)),
    shellMode: world.shellMode ?? "desktop",
    mobileViews: { [WORKSPACE.id]: world.mobile ?? mobileHistory() },
  };
  seedClientState(state);
}
