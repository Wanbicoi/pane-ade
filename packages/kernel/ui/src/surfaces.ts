import {
  type DockSurface,
  dockSurfacesOf,
  type FloatSurface,
  floatSurfacesOf,
  type LayoutNode,
  type Pane,
  paneSurfaceKind,
  surfaceRoots,
} from "@pane-ade/core";
import type { ClientState } from "./store.ts";

/**
 * The layout tree of a workspace's surface. Null for no workspace, a surface the client has
 * not heard of, or a surface with no tree.
 */
export function workspaceRoot(
  state: Pick<ClientState, "surfaces">,
  workspaceId: string | null,
): LayoutNode | null {
  const surface = workspaceId === null ? undefined : state.surfaces[workspaceId];
  return surface?.kind === "workspace" ? surface.root : null;
}

/** The dock's surfaces in priority order. */
export function dockSides(state: Pick<ClientState, "surfaces">): DockSurface[] {
  return dockSurfacesOf(Object.values(state.surfaces));
}

/** The floating windows' surfaces, back to front (ordered by `z`). */
export function floatSurfaces(state: Pick<ClientState, "surfaces">): FloatSurface[] {
  return floatSurfacesOf(Object.values(state.surfaces));
}

/** The panes that sit on a float surface; they ride in `surfacePanes` with the dock's. */
export function floatPanes(state: Pick<ClientState, "surfaces" | "surfacePanes">): Pane[] {
  return state.surfacePanes.filter((pane) => paneSurfaceKind(state.surfaces, pane) === "float");
}

/**
 * The layout trees a maximize can lift: a workspace's own, then each dock side's. A float's tree
 * is not in it, because a floating window is never maximized.
 */
export function maximizableRoots(
  state: Pick<ClientState, "surfaces">,
  workspaceId: string | null,
): Array<LayoutNode | null> {
  return [workspaceRoot(state, workspaceId), ...surfaceRoots(dockSides(state))];
}

/**
 * The layout trees the shell shows for a workspace: its own first, then each dock side's, then
 * each float's back to front. Feeds `findLayoutTab` and the stack lookups.
 */
export function shownRoots(
  state: Pick<ClientState, "surfaces">,
  workspaceId: string | null,
): Array<LayoutNode | null> {
  return [...maximizableRoots(state, workspaceId), ...surfaceRoots(floatSurfaces(state))];
}
