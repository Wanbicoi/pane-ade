import type { Migration } from "@pane-ade/db";

/**
 * Optional grouping: a workspace may name another workspace as its parent. The
 * kernel stores the link and gives it no meaning; a pane decides what a
 * child is (for example a git worktree of the parent repository).
 */
export const Migration0002: Migration = {
  async up(db) {
    await db.schema.alterTable("workspaces").addColumn("parent_id", "text").execute();
  },
  async down(db) {
    await db.schema.alterTable("workspaces").dropColumn("parent_id").execute();
  },
};
