import type { PaneHostContext } from "@pane-ade/sdk/server";
import { z } from "@pane-ade/sdk/server";
import type { PaneSite } from "../shared/index.ts";

// The system database's `panes` and `surfaces` tables, read-only: one pane row per pane in the
// layout, and one surface row per area that holds a layout tree (a workspace's id is its surface's id).
interface SystemSchema {
  panes: { id: string; type: string; config: string; surface_id: string };
  surfaces: { id: string; kind: string };
}

const configSchema = z.record(z.string(), z.unknown());

/** A pane's stored config as an object; anything else (or text that is not JSON) is no config. */
function configOf(text: string): Record<string, unknown> {
  try {
    const parsed = configSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

/**
 * Where each of the given panes is now: its place (type and config, for a card to reopen it
 * later) and its workspace (none for a pane on the dock). A pane not in the layout (already closed) has no site here; the
 * caller keeps the site it stored. A failed read is logged and gives no sites, so the board still
 * syncs.
 */
export async function sitesOf(
  ctx: PaneHostContext,
  paneIds: readonly string[],
): Promise<Map<string, PaneSite>> {
  const sites = new Map<string, PaneSite>();
  try {
    const db = await ctx.openSystemDatabase<SystemSchema>();
    const rows = await db
      .selectFrom("panes")
      .select(["id", "type", "config", "surface_id"])
      .execute();
    const workspaceIds = new Set(
      (await db.selectFrom("surfaces").select("id").where("kind", "=", "workspace").execute()).map(
        (row) => row.id,
      ),
    );
    for (const row of rows) {
      if (paneIds.includes(row.id)) {
        sites.set(row.id, {
          place: { type: row.type, config: configOf(row.config) },
          workspaceId: workspaceIds.has(row.surface_id) ? row.surface_id : null,
        });
      }
    }
  } catch (cause: unknown) {
    ctx.log("warn", `places failed: ${String(cause)}`);
  }
  return sites;
}
