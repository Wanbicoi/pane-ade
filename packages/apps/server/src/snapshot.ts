import type { Surface } from "@pane-ade/core";
import { createLogger } from "@pane-ade/core/logger";
import type { SurfaceService } from "@pane-ade/layout";
import type { LayoutError, Snapshot } from "@pane-ade/protocol";
import type { PaneAdeServices } from "./services.ts";

const log = createLogger("server");

interface ReadSurface {
  surface: Surface;
  layoutError?: LayoutError;
}

// @unit server.read-surface Read a surface, reporting an unreadable tree
// An unreadable tree is state the shell has to see: it names the
// surface and the recovery in `layoutError` instead of failing the whole
// projection (a dock side's is logged only: its recovery is the dock reset). A workspace with no tree yet is an empty surface, which is not an error.
// `null` means no surface has that id (a removed workspace's), or a float that cannot be read:
// the shell never draws it, the log names it with the remedy, and `floating.closeAll` deletes it.
export async function readSurface(
  surfaces: Pick<SurfaceService, "read">,
  surfaceId: string,
): Promise<ReadSurface | null> {
  const read = await surfaces.read(surfaceId);
  if (!read) return null;
  if (read.error === undefined) return { surface: read.surface };
  if (read.surface.kind === "float") {
    log.error(read.error);
    return null;
  }
  log.warn(read.error);
  // A dock side recovers through the dock reset, not the workspace banner.
  if (read.surface.kind !== "workspace") return { surface: read.surface };
  return { surface: read.surface, layoutError: { surfaceId, message: read.error } };
}

// @unit server.snapshot-build Build the state snapshot
// Projects workspaces, every surface and every pane
// into one state payload. Config travels on its own channel. An unreadable
// tree is surfaced as `layoutError` for the active workspace's surface, which names the surface and the
// recovery (reset the layout), rather than failing every snapshot or leaving
// the user with a silent empty workspace.
export async function buildSnapshot(services: PaneAdeServices): Promise<Omit<Snapshot, "rev">> {
  const { workspaces, layout, surfaces, dock } = services;
  // @call workspace.list List workspaces
  const workspacesList = await workspaces.list();
  // @call workspace.get-active-id Read active id
  const activeWorkspaceId = await workspaces.getActiveId();
  // @call layout.dock-heal Repair the dock's trees against its panes
  await dock.heal();
  // @call layout.surface-read-all Read every surface
  const allReads = await surfaces.readAll();
  // A float that cannot be read is logged and left out with its panes: drawn empty it would hide the fault.
  const unreadable = new Set<string>();
  for (const read of allReads) {
    if (read.surface.kind !== "float" || read.error === undefined) continue;
    log.error(read.error);
    unreadable.add(read.surface.id);
  }
  const reads = allReads.filter((read) => !unreadable.has(read.surface.id));
  // @call layout.list-all-panes List every pane
  const panes = (await layout.listAllPanes()).filter((pane) => !unreadable.has(pane.surfaceId));
  const active = reads.find((read) => read.surface.id === activeWorkspaceId);
  if (active?.error !== undefined) log.warn(active.error);
  // @call layout.list-mobile-views-service Read every workspace's mobile view
  const mobile = await layout.listMobileViews();
  return {
    workspaces: workspacesList,
    activeWorkspaceId,
    panes,
    surfaces: Object.fromEntries(reads.map((read) => [read.surface.id, read.surface])),
    ...(active?.error !== undefined
      ? { layoutError: { surfaceId: active.surface.id, message: active.error } }
      : {}),
    mobile,
  };
}
