import type { Migration } from "@pane-ade/db";
import { sql } from "kysely";

/*
 * A floating window is a surface of its own. Every pane with `floating = 1` becomes the only tab
 * of a float surface (`f_<pane id>`) and its row points at it. The float columns hold the window's
 * geometry; the windows cascade and stack in row order, as new floats would. A float pane had no
 * remembered size, so each window gets the default one. `panes.floating` goes away: a pane floats
 * when its surface is a float.
 *
 * The cascade is written out in literals, never read from core, so a later change to the live
 * constants cannot change what an upgrade stores.
 */

const CASCADE_STEP = 24;
const CASCADE_SLOTS = 8;
const WIDTH = 560;
const HEIGHT = 360;

export const Migration0017: Migration = {
  async up(db) {
    await db.transaction().execute(async (trx) => {
      for (const column of ["dx", "dy", "width", "height", "z"]) {
        await trx.schema.alterTable("surfaces").addColumn(column, "integer").execute();
      }
      const floating = await sql<{ id: string }>`
        SELECT id FROM panes WHERE floating = 1 ORDER BY sort, created_at, id
      `.execute(trx);
      for (const [index, { id }] of floating.rows.entries()) {
        const floatId = `f_${id}`;
        const root = { type: "stack", tabs: [{ pane: id }], active: id };
        const offset = (index % CASCADE_SLOTS) * CASCADE_STEP;
        await sql`
          INSERT INTO surfaces (id, kind, root, dx, dy, width, height, z)
          VALUES (${floatId}, 'float', ${JSON.stringify(root)}, ${offset}, ${offset},
            ${WIDTH}, ${HEIGHT}, ${index + 1})
        `.execute(trx);
        await sql`UPDATE panes SET surface_id = ${floatId} WHERE id = ${id}`.execute(trx);
      }
      await trx.schema.alterTable("panes").dropColumn("floating").execute();
    });
  },
};
