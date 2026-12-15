import { DOCK_SIDES, type DockSide } from "./dock.ts";
import { newId } from "./ids.ts";
import type { LayoutNode } from "./layout.ts";
import type { Pane } from "./pane.ts";

interface SurfaceBase {
  /** A workspace surface's id is its workspace's id; a dock surface's is `dock:<side>`; a float's is `f_<random>`. */
  id: string;
  /** The layout tree the surface holds; null while it holds no pane. */
  root: LayoutNode | null;
}

/** @public The layout area of one workspace. */
export interface WorkspaceSurface extends SurfaceBase {
  kind: "workspace";
}

/** One side of the dock: it surrounds the workspace and survives workspace switches. */
export interface DockSurface extends SurfaceBase {
  kind: "dock";
  side: DockSide;
  /** Priority among the dock sides: the lowest spans the full length, later ones nest inside it. */
  order: number;
  /** Pixel size along the dock's cross axis; the default applies while unset. */
  size?: number;
  /** Folded to a thin strip that expands on click. Stored as `true` when folded and omitted when expanded. */
  collapsed?: true;
}

/**
 * One floating window: a small workspace of its own that tiles and tabs its panes. Floats are
 * global (shown in every workspace, like the dock). The server deletes a float in the transaction
 * in which its tree becomes empty, so a stored float always holds a pane.
 */
export interface FloatSurface extends SurfaceBase {
  kind: "float";
  /** Offset of the window's center from the viewport's center, in CSS px; needs no viewport size. */
  dx: number;
  dy: number;
  /** Size in CSS px, within `FLOAT_MIN_*` and `FLOAT_MAX_SIZE`. */
  width: number;
  height: number;
  /** Stacking order among floats; a raise sets it to the highest plus one. */
  z: number;
}

/**
 * Every area that holds a layout tree. A pane's `surfaceId` names the surface its tab sits in.
 * A new kind is one more member of this union.
 */
export type Surface = WorkspaceSurface | DockSurface | FloatSurface;

/** @public The kinds of surface. */
export type SurfaceKind = Surface["kind"];

/** @public Every surface by id. */
export type Surfaces = Readonly<Record<string, Surface>>;

/** Smallest size of a floating window, in CSS px. */
export const FLOAT_MIN_WIDTH = 240;
export const FLOAT_MIN_HEIGHT = 160;
/** Largest width or height of a floating window, in CSS px. */
export const FLOAT_MAX_SIZE = 4000;
/** Largest distance of a window's center from the viewport's center, per axis, in CSS px. */
export const FLOAT_MAX_OFFSET = 4000;
/** Size of a float whose pane type declares no `floatSize`. */
export const FLOAT_DEFAULT_SIZE = { width: 560, height: 360 } as const;
/** How far each new float starts from the one before, in CSS px per axis. */
export const FLOAT_CASCADE_STEP = 24;
/** Floats before the cascade starts over at the center. */
export const FLOAT_CASCADE_SLOTS = 8;

/** The placement of a floating window: `dx` and `dy` are the center's offset from the viewport's center. */
export interface FloatGeometry {
  dx: number;
  dy: number;
  width: number;
  height: number;
}

// @unit core.new-float-surface-id Name a new floating window
// Float ids are generated, `f_<random>`, and never equal a workspace id.
export function newFloatSurfaceId(): string {
  return newId("f");
}

// @unit core.is-float-surface Tell whether a surface is a floating window
export function isFloatSurface(surface: Surface): surface is FloatSurface {
  return surface.kind === "float";
}

// @unit core.float-surfaces-of List the floating windows among some surfaces, lowest first
// Ordered by `z`, then id, so the last one is on top and equal values stay stable.
export function floatSurfacesOf(surfaces: Iterable<Surface>): FloatSurface[] {
  return [...surfaces].filter(isFloatSurface).sort((a, b) => a.z - b.z || a.id.localeCompare(b.id));
}

function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

// @unit core.clamp-float-geometry Keep a floating window's size and offset within bounds, as whole pixels
// Size stays within the minimum and `FLOAT_MAX_SIZE`; a non-finite number falls back to the
// default size or a centered offset. A caller reads the clamped result back, never its input.
export function clampFloatGeometry(geometry: FloatGeometry): FloatGeometry {
  return {
    dx: clampInt(geometry.dx, -FLOAT_MAX_OFFSET, FLOAT_MAX_OFFSET, 0),
    dy: clampInt(geometry.dy, -FLOAT_MAX_OFFSET, FLOAT_MAX_OFFSET, 0),
    width: clampInt(geometry.width, FLOAT_MIN_WIDTH, FLOAT_MAX_SIZE, FLOAT_DEFAULT_SIZE.width),
    height: clampInt(geometry.height, FLOAT_MIN_HEIGHT, FLOAT_MAX_SIZE, FLOAT_DEFAULT_SIZE.height),
  };
}

// @unit core.next-float-geometry Place a new floating window one cascade step from the existing ones
// Offset is `FLOAT_CASCADE_STEP` times the number of existing floats, starting over after
// `FLOAT_CASCADE_SLOTS`, so each title stays reachable and no window drifts off screen.
// `size` is the pane type's `floatSize`; without it the default applies.
export function nextFloatGeometry(
  existing: Iterable<FloatSurface>,
  size?: { readonly w: number; readonly h: number },
): FloatGeometry {
  const count = [...existing].length;
  const offset = (count % FLOAT_CASCADE_SLOTS) * FLOAT_CASCADE_STEP;
  return clampFloatGeometry({
    dx: offset,
    dy: offset,
    width: size?.w ?? FLOAT_DEFAULT_SIZE.width,
    height: size?.h ?? FLOAT_DEFAULT_SIZE.height,
  });
}

// @unit core.next-float-z Pick the stacking value that puts a window above every float
export function nextFloatZ(existing: Iterable<FloatSurface>): number {
  return Math.max(0, ...[...existing].map((float) => float.z)) + 1;
}

// @unit core.dock-surface-id Name the surface of a dock side
export function dockSurfaceId(side: DockSide): string {
  return `dock:${side}`;
}

// @unit core.is-dock-surface Tell whether a surface is a dock side
export function isDockSurface(surface: Surface): surface is DockSurface {
  return surface.kind === "dock";
}

// @unit core.pane-surface-kind Answer the kind of the surface a pane sits in
// Undefined when the surfaces hold none with the pane's surface id. A caller that
// scopes by workspace tests `kind !== "workspace"`, which also treats an unknown surface as not one.
export function paneSurfaceKind(
  surfaces: Surfaces,
  pane: Pick<Pane, "surfaceId">,
): SurfaceKind | undefined {
  return surfaces[pane.surfaceId]?.kind;
}

// @unit core.dock-surfaces-of List the dock sides among some surfaces in priority order
export function dockSurfacesOf(surfaces: Iterable<Surface>): DockSurface[] {
  return [...surfaces].filter(isDockSurface).sort((a, b) => a.order - b.order);
}

// @unit core.surface-roots List the layout trees of some surfaces, in their order
// The trees that hold panes and layout tabs; a surface with no tree stays as a null entry.
export function surfaceRoots(surfaces: Iterable<Surface>): Array<LayoutNode | null> {
  return [...surfaces].map((surface) => surface.root);
}

// @unit core.empty-dock-surfaces Build a dock with no panes, one surface per side in priority order
// Configured sides come first in their listed order, then the sides the config left
// out in the default order, so every side keeps a slot a pane can later be dragged into.
export function emptyDockSurfaces(configured: readonly DockSide[]): DockSurface[] {
  const order = [...configured, ...DOCK_SIDES.filter((side) => !configured.includes(side))];
  return order.map((side, index) => ({
    id: dockSurfaceId(side),
    kind: "dock",
    side,
    order: index,
    root: null,
  }));
}
