import type { Migration } from "@pane-ade/db";

/**
 * NOTE: A dock seeded before its configured panes existed holds nothing, so it would never
 * seed again (seeding happens once). Dropping the record lets the next start seed it
 * from config. A record with any pane in it is real user content and is left alone.
 */
export const Migration0010: Migration = {
  async up(db) {
    const row = await db
      .selectFrom("dock")
      .select("root")
      .where("id", "=", "dock")
      .executeTakeFirst();
    if (!row) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(row.root);
    } catch {
      return;
    }
    if (typeof parsed !== "object" || parsed === null) return;
    const sides = Reflect.get(parsed, "sides");
    if (!Array.isArray(sides)) return;
    if (
      sides.every(
        (side) => typeof side === "object" && side !== null && Reflect.get(side, "stack") === null,
      )
    ) {
      await db.deleteFrom("dock").where("id", "=", "dock").execute();
    }
  },
};
