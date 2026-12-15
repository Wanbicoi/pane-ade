import type { Migration } from "@pane-ade/db";
import { sql } from "kysely";

/*
 * Every split child is a stack: a split inside a split rides in a stack of its own as that stack's
 * one layout tab, so it is a tab group with its own strip, close and grip. The rows of a stored
 * tree are converted in place: each split row under a split row gets a new stack row at its
 * position and a new layout tab row under it, and the split moves under the layout tab, keeping its
 * own children. The new ids are written out here, never read from core, so a later change to the
 * live id format cannot change what an upgrade stores.
 */

function randomId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
}

/** The splits that sit directly under a split, as they are before the wrapping. */
interface Nested {
  id: string;
  surface_id: string;
  parent_id: string;
  position: number;
}

/** The temporary position that frees a parent's slot while the group takes it. */
const PARKED_AT = 1_000_000;

export const Migration0019: Migration = {
  async up(db) {
    await db.transaction().execute(async (trx) => {
      const nested = await sql<Nested>`
        SELECT child.id, child.surface_id, child.parent_id, child.position
        FROM surface_nodes AS child
        JOIN surface_nodes AS parent ON parent.id = child.parent_id
        WHERE child.kind = 'split' AND parent.kind = 'split'
      `.execute(trx);
      for (const split of nested.rows) {
        const stack = randomId("n");
        const tab = randomId("tabs");
        await sql`
          UPDATE surface_nodes SET position = ${split.position + PARKED_AT} WHERE id = ${split.id}
        `.execute(trx);
        await sql`
          INSERT INTO surface_nodes
            (id, surface_id, parent_id, position, kind, dir, header, title, active_id, pane_id)
          VALUES (${stack}, ${split.surface_id}, ${split.parent_id}, ${split.position}, 'stack',
            NULL, NULL, NULL, ${tab}, NULL)
        `.execute(trx);
        await sql`
          INSERT INTO surface_nodes
            (id, surface_id, parent_id, position, kind, dir, header, title, active_id, pane_id)
          VALUES (${tab}, ${split.surface_id}, ${stack}, 0, 'layout-tab', NULL, NULL, NULL, NULL, NULL)
        `.execute(trx);
        await sql`
          UPDATE surface_nodes SET parent_id = ${tab}, position = 0 WHERE id = ${split.id}
        `.execute(trx);
      }
    });
  },
};
