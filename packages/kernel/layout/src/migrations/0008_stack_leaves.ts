import type { Migration } from "@pane-ade/db";

interface StoredNode {
  type: string;
  [key: string]: unknown;
}

function wrapPaneLeaves(node: StoredNode): StoredNode {
  if (node.type === "pane") {
    const paneId = node.paneId;
    return { type: "stack", paneIds: [paneId], active: paneId };
  }
  if (node.type === "split") {
    const children = node.children;
    if (!Array.isArray(children)) throw new Error("layout split has no children array");
    return { ...node, children: children.map(wrapPaneLeaves) };
  }
  return node;
}

function unwrapStacks(node: StoredNode): StoredNode {
  if (node.type === "stack") {
    const paneIds = node.paneIds;
    if (!Array.isArray(paneIds)) throw new Error("layout stack has no paneIds array");
    const leaves = paneIds.map((paneId) => ({ type: "pane", paneId }));
    const [only] = leaves;
    if (leaves.length === 1 && only) return only;
    return { type: "split", dir: "horizontal", children: leaves };
  }
  if (node.type === "split") {
    const children = node.children;
    if (!Array.isArray(children)) throw new Error("layout split has no children array");
    return { ...node, children: children.map(unwrapStacks) };
  }
  return node;
}

async function rewrite(
  db: Parameters<Migration["up"]>[0],
  transform: (node: StoredNode) => StoredNode,
): Promise<void> {
  const rows = await db.selectFrom("layout").select(["workspace_id", "root"]).execute();
  for (const row of rows) {
    const next = JSON.stringify(transform(JSON.parse(row.root)));
    if (next === row.root) continue;
    await db
      .updateTable("layout")
      .set({ root: next })
      .where("workspace_id", "=", row.workspace_id)
      .execute();
  }
}

export const Migration0008: Migration = {
  async up(db) {
    await rewrite(db, wrapPaneLeaves);
  },
  async down(db) {
    await rewrite(db, unwrapStacks);
  },
};
