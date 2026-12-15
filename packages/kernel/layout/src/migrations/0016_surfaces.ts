import type { Migration } from "@pane-ade/db";
import { sql } from "kysely";

/*
 * A surface is every area that holds a layout tree. Each `layout` row becomes a workspace
 * surface (its id is the workspace id), each side of the `dock` record becomes a dock surface
 * (`dock:<side>`), and a pane names its surface in `surface_id` instead of a workspace.
 *
 * Panes of the reserved `dock` scope move to the side whose tree holds them, else to the first
 * side. The reserved scope's workspace row goes away: nothing references it any more.
 *
 * SQLite cannot rename a column that a foreign key names, so the pane table is rebuilt with
 * foreign keys off, like `workspace/0004_workspace_host`, and checked before they come back on.
 */

const DOCK_SCOPE = "dock";
const DEFAULT_SIDES = ["top", "bottom", "left", "right"];

interface StoredSide {
  side: string;
  root: unknown;
  size?: number;
  collapsed?: boolean;
}

interface SurfaceValues {
  id: string;
  kind: "workspace" | "dock";
  side: string | null;
  size: number | null;
  collapsed: number | null;
  ord: number | null;
  root: string | null;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? Object.fromEntries(Object.entries(value))
    : null;
}

// The pane ids a stored tree holds, layout tabs included
function paneIdsOf(node: unknown): string[] {
  const body = record(node);
  if (!body) return [];
  if (Array.isArray(body.children)) return body.children.flatMap(paneIdsOf);
  if (!Array.isArray(body.tabs)) return [];
  return body.tabs.flatMap((tab) => {
    const entry = record(tab);
    if (!entry) return [];
    if (typeof entry.pane === "string") return [entry.pane];
    return paneIdsOf(entry.layout);
  });
}

// The sides of a stored dock record. A record with an unknown or repeated side, or with a
// malformed entry, reads as no record at all, like one that is not JSON.
function storedSides(raw: string | undefined): StoredSide[] {
  if (raw === undefined) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  const sides = record(parsed)?.sides;
  if (!Array.isArray(sides)) return [];
  const stored: StoredSide[] = [];
  for (const entry of sides) {
    const body = record(entry);
    if (!body || typeof body.side !== "string" || !DEFAULT_SIDES.includes(body.side)) return [];
    if (stored.some((known) => known.side === body.side)) return [];
    if (body.size !== undefined && typeof body.size !== "number") return [];
    if (body.collapsed !== undefined && typeof body.collapsed !== "boolean") return [];
    stored.push({
      side: body.side,
      root: body.root ?? null,
      ...(typeof body.size === "number" ? { size: body.size } : {}),
      ...(body.collapsed === true ? { collapsed: true } : {}),
    });
  }
  return stored;
}

export const Migration0016: Migration = {
  async up(db) {
    await sql`PRAGMA foreign_keys = OFF`.execute(db);
    try {
      await db.transaction().execute(async (trx) => {
        await trx.schema
          .createTable("surfaces")
          .addColumn("id", "text", (col) => col.primaryKey())
          .addColumn("kind", "text", (col) => col.notNull())
          .addColumn("side", "text")
          .addColumn("size", "integer")
          .addColumn("collapsed", "integer")
          .addColumn("ord", "integer")
          .addColumn("root", "text")
          .execute();

        const layouts = await trx.selectFrom("layout").select(["workspace_id", "root"]).execute();
        const workspaces = await trx.selectFrom("workspaces").select("id").execute();
        const dockRow = await trx
          .selectFrom("dock")
          .select("root")
          .where("id", "=", DOCK_SCOPE)
          .executeTakeFirst();
        const dockPanes = await trx
          .selectFrom("panes")
          .select("id")
          .where("workspace_id", "=", DOCK_SCOPE)
          .execute();

        const surfaces: SurfaceValues[] = [];
        const rootOf = new Map(layouts.map((row) => [row.workspace_id, row.root]));
        for (const { id } of workspaces) {
          if (id === DOCK_SCOPE) continue;
          surfaces.push({
            id,
            kind: "workspace",
            side: null,
            size: null,
            collapsed: null,
            ord: null,
            root: rootOf.get(id) ?? null,
          });
        }
        let sides = storedSides(dockRow?.root);
        // A dock with panes and no record still needs a surface to hold them.
        if (sides.length === 0 && dockPanes.length > 0) {
          sides = DEFAULT_SIDES.map((side) => ({ side, root: null }));
        }
        sides.forEach((entry, index) => {
          surfaces.push({
            id: `dock:${entry.side}`,
            kind: "dock",
            side: entry.side,
            size: entry.size ?? null,
            collapsed: entry.collapsed ? 1 : null,
            ord: index,
            root: entry.root === null ? null : JSON.stringify(entry.root),
          });
        });
        for (const surface of surfaces) await trx.insertInto("surfaces").values(surface).execute();

        const sideOfPane = new Map<string, string>();
        for (const entry of sides) {
          for (const paneId of paneIdsOf(entry.root)) {
            if (!sideOfPane.has(paneId)) sideOfPane.set(paneId, `dock:${entry.side}`);
          }
        }
        const [firstSide] = sides;
        const fallback = firstSide ? `dock:${firstSide.side}` : DOCK_SCOPE;

        await trx.schema
          .createTable("panes_next")
          .addColumn("id", "text", (col) => col.primaryKey())
          .addColumn("surface_id", "text", (col) =>
            col.notNull().references("surfaces.id").onDelete("cascade"),
          )
          .addColumn("type", "text", (col) => col.notNull())
          .addColumn("title", "text")
          .addColumn("config", "text", (col) => col.notNull().defaultTo("{}"))
          .addColumn("sort", "integer", (col) => col.notNull().defaultTo(0))
          .addColumn("created_at", "integer", (col) => col.notNull())
          .addColumn("updated_at", "integer", (col) => col.notNull())
          .addColumn("floating", "integer", (col) => col.notNull().defaultTo(0))
          .addColumn("opened_by", "text", (col) => col.references("panes.id").onDelete("set null"))
          .execute();
        await sql`
          INSERT INTO panes_next
            (id, surface_id, type, title, config, sort, created_at, updated_at, floating, opened_by)
          SELECT id, workspace_id, type, title, config, sort, created_at, updated_at, floating, opened_by
          FROM panes WHERE workspace_id <> ${DOCK_SCOPE}
        `.execute(trx);
        for (const { id } of dockPanes) {
          await sql`
            INSERT INTO panes_next
              (id, surface_id, type, title, config, sort, created_at, updated_at, floating, opened_by)
            SELECT id, ${sideOfPane.get(id) ?? fallback}, type, title, config, sort, created_at,
              updated_at, floating, opened_by
            FROM panes WHERE id = ${id}
          `.execute(trx);
        }
        await trx.schema.dropTable("panes").execute();
        await sql`ALTER TABLE panes_next RENAME TO panes`.execute(trx);
        await trx.schema.dropTable("layout").execute();
        await trx.schema.dropTable("dock").execute();
        await trx.deleteFrom("workspaces").where("id", "=", DOCK_SCOPE).execute();
        const broken = await sql`PRAGMA foreign_key_check`.execute(trx);
        if (broken.rows.length > 0) {
          throw new Error("moving panes to surfaces left rows that reference a missing surface");
        }
      });
    } finally {
      await sql`PRAGMA foreign_keys = ON`.execute(db);
    }
  },
};
