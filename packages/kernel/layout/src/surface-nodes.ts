import {
  type LayoutNode,
  newId,
  PaneAdeError,
  STACK_HEADERS,
  type StackHeader,
  type Tab,
  tabKey,
} from "@pane-ade/core";
import type { PaneAdeExecutor } from "@pane-ade/db";
import { MAX_DEPTH } from "./tree.ts";

/** One row of `surface_nodes`: a split, a stack, or a tab of a stack. */
export interface StoredNode {
  id: string;
  surface_id: string;
  parent_id: string | null;
  position: number;
  kind: string;
  dir: string | null;
  header: string | null;
  title: string | null;
  active_id: string | null;
  pane_id: string | null;
}

// @unit layout.assemble-tree Assemble a surface's layout tree from its rows
// The rows of one surface; null when it has none. A row that cannot be part of a tree is an
// error, never a guess: the next write would otherwise replace a tree other panes depend on.
// `closedPane` is for the moment after that pane's row was deleted and its tab went with it. Only
// what the cascade itself leaves is tolerated then: a stack, layout tab or split left empty
// vanishes, and a stack that showed the closed pane or a vanished layout tab shows its first tab.
export function assembleTree(rows: readonly StoredNode[], closedPane?: string): LayoutNode | null {
  const children = new Map<string | null, StoredNode[]>();
  for (const row of rows) {
    const siblings = children.get(row.parent_id);
    if (siblings) siblings.push(row);
    else children.set(row.parent_id, [row]);
  }
  const childrenOf = (id: string | null): StoredNode[] =>
    (children.get(id) ?? []).toSorted((a, b) => a.position - b.position);
  const reached = new Set<string>();
  const gone = new Set<string>(closedPane === undefined ? [] : [closedPane]);

  const emptied = (reason: string, key: string | null): null => {
    if (closedPane === undefined) throw new PaneAdeError(reason);
    if (key !== null) gone.add(key);
    return null;
  };

  const tabOf = (row: StoredNode, depth: number): Tab | null => {
    reached.add(row.id);
    const title = row.title === null ? {} : { title: row.title };
    if (row.kind === "pane-tab") {
      if (row.pane_id === null) throw new PaneAdeError(`tab ${row.id} names no pane`);
      return { pane: row.pane_id, ...title };
    }
    if (row.kind !== "layout-tab") {
      throw new PaneAdeError(`${row.kind} ${row.id} sits in a stack`);
    }
    const [inner, ...extra] = childrenOf(row.id);
    if (extra.length > 0) throw new PaneAdeError(`layout tab ${row.id} holds more than one layout`);
    if (inner === undefined) return emptied(`layout tab ${row.id} holds no layout`, row.id);
    const layout = nodeOf(inner, depth + 1);
    if (layout === null) return emptied(`layout tab ${row.id} holds no layout`, row.id);
    return { id: row.id, layout, ...title };
  };

  const nodeOf = (row: StoredNode, depth: number): LayoutNode | null => {
    if (depth > MAX_DEPTH) throw new PaneAdeError("layout tree is too deeply nested");
    reached.add(row.id);
    if (row.kind === "split") {
      const dir = row.dir === "horizontal" || row.dir === "vertical" ? row.dir : null;
      if (dir === null) throw new PaneAdeError(`split ${row.id} has no direction`);
      const nodes = childrenOf(row.id)
        .map((child) => nodeOf(child, depth + 1))
        .filter((child): child is LayoutNode => child !== null);
      if (nodes.length === 0) return emptied(`split ${row.id} has no children`, null);
      return { type: "split", dir, children: nodes };
    }
    if (row.kind !== "stack") throw new PaneAdeError(`${row.kind} ${row.id} sits outside a stack`);
    const tabs = childrenOf(row.id)
      .map((tab) => tabOf(tab, depth))
      .filter((tab): tab is Tab => tab !== null);
    const [first] = tabs;
    if (first === undefined) return emptied(`stack ${row.id} has no tabs`, null);
    const shown = tabs.find((tab) => tabKey(tab) === row.active_id);
    if (shown === undefined && !gone.has(row.active_id ?? "")) {
      throw new PaneAdeError(`stack ${row.id} shows a tab it does not hold`);
    }
    const header = headerOf(row);
    return {
      type: "stack",
      tabs,
      active: tabKey(shown ?? first),
      ...(header === undefined ? {} : { header }),
    };
  };

  const [root, ...extraRoots] = childrenOf(null);
  if (extraRoots.length > 0) throw new PaneAdeError("the surface has more than one root");
  if (root === undefined) return null;
  const tree = nodeOf(root, 0);
  if (reached.size !== rows.length) throw new PaneAdeError("some rows are not part of the tree");
  return tree;
}

function headerOf(row: StoredNode): StackHeader | undefined {
  if (row.header === null) return undefined;
  const header = STACK_HEADERS.find((candidate) => candidate === row.header);
  if (header === undefined) throw new PaneAdeError(`stack ${row.id} has an unknown header`);
  return header;
}

// @unit layout.tree-rows Lay a layout tree out as the rows of its surface
// Parents come before their children, so a row's parent exists when the row is inserted. A pane tab
// takes its pane's id and a layout tab its own, so the id of a tab is the key the tree names it by.
export function rowsOfTree(surfaceId: string, root: LayoutNode): StoredNode[] {
  const rows: StoredNode[] = [];
  const row = (
    id: string,
    parent: string | null,
    position: number,
    kind: string,
    columns: Partial<StoredNode>,
  ): void => {
    rows.push({
      id,
      surface_id: surfaceId,
      parent_id: parent,
      position,
      kind,
      dir: null,
      header: null,
      title: null,
      active_id: null,
      pane_id: null,
      ...columns,
    });
  };
  const add = (node: LayoutNode, parent: string | null, position: number): void => {
    const id = newId("n");
    if (node.type === "split") {
      row(id, parent, position, "split", { dir: node.dir });
      node.children.forEach((child, index) => {
        add(child, id, index);
      });
      return;
    }
    row(id, parent, position, "stack", { header: node.header ?? null, active_id: node.active });
    node.tabs.forEach((tab, index) => {
      const title = tab.title ?? null;
      if ("pane" in tab) {
        row(tab.pane, id, index, "pane-tab", { title, pane_id: tab.pane });
        return;
      }
      row(tab.id, id, index, "layout-tab", { title });
      add(tab.layout, tab.id, 0);
    });
  };
  add(root, null, 0);
  return rows;
}

// Rows per insert statement: ten columns each stay far below SQLite's limit of bound variables
const INSERT_ROWS = 500;

// A tab key the database already holds on a surface
function isRepeatedKey(error: unknown): boolean {
  return (
    error instanceof Error && error.message.includes("UNIQUE constraint failed: surface_nodes")
  );
}

// The first tab key a set of rows holds twice
function repeatedTabKey(rows: readonly StoredNode[]): string | null {
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row.kind.endsWith("-tab")) continue;
    if (seen.has(row.id)) return row.id;
    seen.add(row.id);
  }
  return null;
}

// The error for a tab whose key another surface already holds: it names the key, that surface and,
// for a pane, the surface that owns it. Null when no other surface holds a key of these rows.
async function heldElsewhere(
  ex: PaneAdeExecutor,
  surfaceId: string,
  rows: readonly StoredNode[],
): Promise<PaneAdeError | null> {
  const keys = rows.filter((row) => row.kind.endsWith("-tab")).map((row) => row.id);
  const held = await ex
    .selectFrom("surface_nodes")
    .select(["id", "kind", "surface_id"])
    .where("id", "in", keys)
    .where("surface_id", "!=", surfaceId)
    .executeTakeFirst();
  if (!held) return null;
  if (held.kind !== "pane-tab") {
    return new PaneAdeError(
      `layout holds tab ${held.id} more than once: surface ${held.surface_id} holds it`,
    );
  }
  const owner = await ex
    .selectFrom("panes")
    .select("surface_id")
    .where("id", "=", held.id)
    .executeTakeFirst();
  return new PaneAdeError(
    `pane ${held.id} has its tab on surface ${held.surface_id} and is owned by surface ${owner?.surface_id ?? "(none)"}; it cannot be a tab of surface ${surfaceId}`,
  );
}

// @unit layout.replace-tree Replace a surface's rows by those of a tree
// The unique keys of the table are the source of truth for a pane or layout tab held by another
// surface; a key repeated inside the tree is found before any insert. Either way the error names the tab.
export async function replaceTreeIn(
  ex: PaneAdeExecutor,
  surfaceId: string,
  root: LayoutNode | null,
): Promise<void> {
  await ex.deleteFrom("surface_nodes").where("surface_id", "=", surfaceId).execute();
  if (root === null) return;
  const rows = rowsOfTree(surfaceId, root);
  const repeated = repeatedTabKey(rows);
  if (repeated !== null) throw new PaneAdeError(`layout holds tab ${repeated} more than once`);
  for (let at = 0; at < rows.length; at += INSERT_ROWS) {
    try {
      await ex
        .insertInto("surface_nodes")
        .values(rows.slice(at, at + INSERT_ROWS))
        .execute();
    } catch (error) {
      if (!isRepeatedKey(error)) throw error;
      throw (await heldElsewhere(ex, surfaceId, rows)) ?? error;
    }
  }
}

// @unit layout.assert-tabs-seated Refuse a pane whose tab is not on the surface that owns the pane
// The database checks this at commit with a raw error; run before the commit, for the surfaces an
// operation wrote, it names the pane and both surfaces.
export async function assertTabsSeatedIn(
  ex: PaneAdeExecutor,
  surfaceIds: readonly string[],
): Promise<void> {
  if (surfaceIds.length === 0) return;
  const stray = await ex
    .selectFrom("panes")
    .innerJoin("surface_nodes", "surface_nodes.pane_id", "panes.id")
    .where("surface_nodes.surface_id", "in", [...surfaceIds])
    .whereRef("panes.surface_id", "!=", "surface_nodes.surface_id")
    .select(["panes.id as pane_id", "surface_nodes.surface_id", "panes.surface_id as owner"])
    .executeTakeFirst();
  if (!stray) return;
  throw new PaneAdeError(
    `pane ${stray.pane_id} belongs to surface ${stray.owner} but its tab is on surface ${stray.surface_id}`,
  );
}

// @unit layout.orphan-panes List the panes of some surfaces whose tab no tree holds
export async function orphanPanesIn(
  ex: PaneAdeExecutor,
  surfaceIds: readonly string[],
): Promise<{ id: string; surfaceId: string }[]> {
  if (surfaceIds.length === 0) return [];
  const rows = await ex
    .selectFrom("panes")
    .leftJoin("surface_nodes", "surface_nodes.pane_id", "panes.id")
    .where("surface_nodes.id", "is", null)
    .where("panes.surface_id", "in", [...surfaceIds])
    .select(["panes.id", "panes.surface_id"])
    .orderBy("panes.sort", "asc")
    .orderBy("panes.created_at", "asc")
    .orderBy("panes.id", "asc")
    .execute();
  return rows.map((row) => ({ id: row.id, surfaceId: row.surface_id }));
}
