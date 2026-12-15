import type { Migration } from "@pane-ade/db";

interface StoredNode {
  type: string;
  [key: string]: unknown;
}

function isNode(value: unknown): value is StoredNode {
  return (
    typeof value === "object" && value !== null && typeof Reflect.get(value, "type") === "string"
  );
}

/** A stack that lists `paneIds` becomes a stack of `{ pane }` tabs; every other node keeps its shape. */
function tabifyStacks(node: StoredNode): StoredNode {
  if (node.type === "stack") {
    const { paneIds, ...rest } = node;
    if (!Array.isArray(paneIds)) return node;
    return { ...rest, tabs: paneIds.map((pane) => ({ pane })) };
  }
  if (node.type === "split" && Array.isArray(node.children)) {
    return { ...node, children: node.children.filter(isNode).map(tabifyStacks) };
  }
  return node;
}

async function rewriteLayouts(db: Parameters<Migration["up"]>[0]): Promise<void> {
  const rows = await db.selectFrom("layout").select(["workspace_id", "root"]).execute();
  for (const row of rows) {
    const parsed: unknown = JSON.parse(row.root);
    if (!isNode(parsed)) continue;
    const next = JSON.stringify(tabifyStacks(parsed));
    if (next === row.root) continue;
    await db
      .updateTable("layout")
      .set({ root: next })
      .where("workspace_id", "=", row.workspace_id)
      .execute();
  }
}

async function rewriteDock(db: Parameters<Migration["up"]>[0]): Promise<void> {
  const row = await db
    .selectFrom("dock")
    .select("root")
    .where("id", "=", "dock")
    .executeTakeFirst();
  if (!row) return;
  const parsed: unknown = JSON.parse(row.root);
  if (typeof parsed !== "object" || parsed === null) return;
  const sides = Reflect.get(parsed, "sides");
  if (!Array.isArray(sides)) return;
  const next = JSON.stringify({
    ...parsed,
    sides: sides.map((side) => {
      const root: unknown = typeof side === "object" && side !== null ? side.root : undefined;
      return isNode(root) ? { ...side, root: tabifyStacks(root) } : side;
    }),
  });
  if (next === row.root) return;
  await db.updateTable("dock").set({ root: next }).where("id", "=", "dock").execute();
}

/**
 * NOTE: A stack's tabs become `{ pane }` entries so a tab can also hold a nested layout.
 * Stored layouts and the dock record both carry stacks, so both are rewritten.
 */
export const Migration0011: Migration = {
  async up(db) {
    await rewriteLayouts(db);
    await rewriteDock(db);
  },
};
