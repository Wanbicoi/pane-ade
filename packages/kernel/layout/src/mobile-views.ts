import {
  applyMobileAction,
  EMPTY_MOBILE_VIEW,
  type MobileAction,
  type MobileView,
  mobileViewSchema,
  pruneIn,
} from "@pane-ade/core/mobile-view";
import type { PaneAdeExecutor } from "@pane-ade/db";

/** A stored view that cannot be read is an empty one: it is history, never the user's work. */
function parseView(raw: string): MobileView {
  try {
    const parsed = mobileViewSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : EMPTY_MOBILE_VIEW;
  } catch {
    return EMPTY_MOBILE_VIEW;
  }
}

// @unit layout.get-mobile-view Read one workspace's mobile view, empty before it showed any pane
export async function getMobileViewIn(
  ex: PaneAdeExecutor,
  workspaceId: string,
): Promise<MobileView> {
  const row = await ex
    .selectFrom("mobile_views")
    .select("view")
    .where("workspace_id", "=", workspaceId)
    .executeTakeFirst();
  return row ? parseView(row.view) : EMPTY_MOBILE_VIEW;
}

// @unit layout.list-mobile-views Read the mobile view of every workspace that has one
export async function listMobileViewsIn(ex: PaneAdeExecutor): Promise<Record<string, MobileView>> {
  const rows = await ex.selectFrom("mobile_views").selectAll().execute();
  return Object.fromEntries(rows.map((row) => [row.workspace_id, parseView(row.view)]));
}

async function writeMobileViewIn(
  ex: PaneAdeExecutor,
  workspaceId: string,
  view: MobileView,
): Promise<void> {
  const encoded = JSON.stringify(view);
  await ex
    .insertInto("mobile_views")
    .values({ workspace_id: workspaceId, view: encoded })
    .onConflict((oc) => oc.column("workspace_id").doUpdateSet({ view: encoded }))
    .execute();
}

// @unit layout.apply-mobile-action Apply one phone request to a workspace's mobile view
export async function applyMobileActionIn(
  ex: PaneAdeExecutor,
  workspaceId: string,
  action: MobileAction,
): Promise<void> {
  const view = await getMobileViewIn(ex, workspaceId);
  const next = applyMobileAction(view, action);
  if (next !== view) await writeMobileViewIn(ex, workspaceId, next);
}

// @unit layout.prune-views Keep in every mobile view only the panes `exists` accepts
// Skips the view of `skipWorkspace`. Returns the workspaces whose view changed, so the caller announces them.
async function pruneViewsIn(
  ex: PaneAdeExecutor,
  exists: (paneId: string) => boolean,
  skipWorkspace?: string,
): Promise<string[]> {
  const changed: string[] = [];
  for (const [workspaceId, view] of Object.entries(await listMobileViewsIn(ex))) {
    if (workspaceId === skipWorkspace) continue;
    // @call core.mobile-prune-in Drop the panes `exists` refuses from this view
    const next = pruneIn(view, exists);
    if (next === view) continue;
    // One at a time: every write goes through the one transaction executor, which cannot run two at once.
    await writeMobileViewIn(ex, workspaceId, next);
    changed.push(workspaceId);
  }
  return changed;
}

// @unit layout.prune-mobile-views Drop a removed or moved-away pane from the mobile views that no longer hold it
// A pane of the dock can sit in any workspace's view, so every view is read, not only the pane's
// own. `keepIn` names the one workspace whose view may still hold the pane (a pane that moved there).
export async function pruneMobileViewsIn(
  ex: PaneAdeExecutor,
  removedPaneId: string,
  keepIn?: string,
): Promise<string[]> {
  // @call layout.prune-views Keep every pane but the removed one
  return pruneViewsIn(ex, (id) => id !== removedPaneId, keepIn);
}

// @unit layout.prune-mobile-views-to-panes Drop every pane that no longer exists from the mobile views
// For a write that deletes panes by cascade (a dock reset), so no close path named them.
export async function pruneMobileViewsToPanesIn(ex: PaneAdeExecutor): Promise<string[]> {
  const live = new Set((await ex.selectFrom("panes").select("id").execute()).map((row) => row.id));
  // @call layout.prune-views Keep only the panes that still exist
  return pruneViewsIn(ex, (id) => live.has(id));
}
