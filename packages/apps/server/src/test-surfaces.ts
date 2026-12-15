import { type DockSurface, dockSurfacesOf, type LayoutNode, type Pane } from "@pane-ade/core";
import type { PaneAdeServices } from "./services.ts";

/** The dock's sides in priority order, repaired the way a client sees them. */
export async function dockOf(
  services: PaneAdeServices | null | undefined,
): Promise<{ sides: DockSurface[] }> {
  if (!services) return { sides: [] };
  await services.dock.heal();
  return { sides: dockSurfacesOf((await services.surfaces.readAll()).map((read) => read.surface)) };
}

/** Every pane that sits on a dock side. */
export async function dockPanes(services: PaneAdeServices | null | undefined): Promise<Pane[]> {
  if (!services) return [];
  const { sides } = await dockOf(services);
  const panes = await Promise.all(sides.map((side) => services.layout.listPanes(side.id)));
  return panes.flat();
}

/** Leave a surface with rows that make no tree: a stack that holds no tab. */
export async function corruptSurface(services: PaneAdeServices, surfaceId: string): Promise<void> {
  await services.db.deleteFrom("surface_nodes").where("surface_id", "=", surfaceId).execute();
  await services.db
    .insertInto("surface_nodes")
    .values({
      id: `broken_${surfaceId}`,
      surface_id: surfaceId,
      parent_id: null,
      position: 0,
      kind: "stack",
      active_id: "nothing",
    })
    .execute();
}

/** Leave a surface as the upgrade leaves one whose stored tree it could not convert: no rows, a reason. */
export async function markSurfaceUnreadable(
  services: PaneAdeServices,
  surfaceId: string,
  reason: string,
): Promise<void> {
  await services.db.deleteFrom("surface_nodes").where("surface_id", "=", surfaceId).execute();
  await services.db
    .updateTable("surfaces")
    .set({ layout_error: reason })
    .where("id", "=", surfaceId)
    .execute();
}

/** The tree one surface holds; null for a surface that holds none or does not exist. */
export async function rootOf(
  services: PaneAdeServices | null | undefined,
  surfaceId: string,
): Promise<LayoutNode | null> {
  return (await services?.surfaces.get(surfaceId))?.root ?? null;
}
