import {
  newId,
  type Pane,
  PaneAdeError,
  type PaneRegistry,
  readPaneConfigWith,
} from "@pane-ade/core";
import type { PaneAdeExecutor } from "@pane-ade/db";

interface StoredPane {
  id: string;
  surface_id: string;
  type: string;
  title: string | null;
  config: string;
  sort: number;
  opened_by: string | null;
  created_at: number;
  updated_at: number;
}

// @unit layout.to-pane Validate a DB row into a domain pane
// The DB stores type/config as text; config is validated through the
// injected pane registry. Unknown pane types are tolerated here so removing
// a pane leaves its surface readable; writes stay strict.
export function toPane(registry: PaneRegistry, row: StoredPane): Pane<string, unknown> {
  return {
    id: row.id,
    surfaceId: row.surface_id,
    type: row.type,
    ...(row.title === null ? {} : { title: row.title }),
    config: readPaneConfigWith(registry, row.type, row.config),
    sort: row.sort,
    ...(row.opened_by === null ? {} : { openedBy: row.opened_by }),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** One pane row by id, or null. */
export async function getPaneRowIn(
  ex: PaneAdeExecutor,
  registry: PaneRegistry,
  id: string,
): Promise<Pane<string, unknown> | null> {
  const row = await ex.selectFrom("panes").selectAll().where("id", "=", id).executeTakeFirst();
  return row ? toPane(registry, row) : null;
}

/** The panes whose tab belongs on one surface, in creation order. */
export async function listPaneRowsIn(
  ex: PaneAdeExecutor,
  registry: PaneRegistry,
  surfaceId: string,
): Promise<Pane<string, unknown>[]> {
  const rows = await ex
    .selectFrom("panes")
    .selectAll()
    .where("surface_id", "=", surfaceId)
    .orderBy("sort", "asc")
    .orderBy("created_at", "asc")
    .execute();
  return rows.map((row) => toPane(registry, row));
}

/** Every pane of every surface. */
export async function listEveryPaneRowIn(
  ex: PaneAdeExecutor,
  registry: PaneRegistry,
): Promise<Pane<string, unknown>[]> {
  const rows = await ex
    .selectFrom("panes")
    .selectAll()
    .orderBy("sort", "asc")
    .orderBy("created_at", "asc")
    .execute();
  return rows.map((row) => toPane(registry, row));
}

interface NewPaneRow {
  surfaceId: string;
  type: string;
  /** Already validated against the pane type. */
  config: unknown;
  openedBy: string | undefined;
  now: number;
}

/**
 * Insert one pane row at the end of its surface's order. The row alone: the caller places
 * the pane's tab in the same transaction, so a pane never outlives half of its placement.
 */
export async function insertPaneRowIn(
  ex: PaneAdeExecutor,
  registry: PaneRegistry,
  input: NewPaneRow,
): Promise<Pane<string, unknown>> {
  const siblings = await listPaneRowsIn(ex, registry, input.surfaceId);
  const maxSort = siblings.reduce((max, pane) => Math.max(max, pane.sort), 0);
  const id = newId("p");
  await ex
    .insertInto("panes")
    .values({
      id,
      surface_id: input.surfaceId,
      type: input.type,
      config: JSON.stringify(input.config),
      sort: maxSort + 1,
      opened_by: input.openedBy ?? null,
      created_at: input.now,
      updated_at: input.now,
    })
    .execute();
  const created = await getPaneRowIn(ex, registry, id);
  if (!created) throw new PaneAdeError(`pane disappeared right after creation: ${id}`);
  return created;
}
