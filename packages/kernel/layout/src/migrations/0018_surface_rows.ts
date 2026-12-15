import { createLogger } from "@pane-ade/core/logger";
import type { Migration } from "@pane-ade/db";
import { sql } from "kysely";

/*
 * A surface's layout tree is rows of `surface_nodes` instead of the JSON in `surfaces.root`, so
 * the database itself says which pane sits where: a pane is in at most one tab (`UNIQUE(pane_id)`)
 * and that tab is on the surface that owns the pane (the deferred composite foreign key).
 *
 * The pane table is rebuilt to give `(id, surface_id)` a unique key for that foreign key to name,
 * with foreign keys off, like `0016_surfaces`. Every stored tree is then converted:
 * - a root that is not JSON, not a tree, or nested deeper than a layout may be gets no rows, a
 *   line in the log and its reason in `surfaces.layout_error`: the surface is an error state that
 *   refuses writes until it is reset, never an empty surface, and its panes stay linked;
 * - a tab naming a pane that does not exist, or one owned by another surface, is dropped, and a
 *   stack, layout tab or split it leaves empty goes with it;
 * - a pane whose tab is missing stays a pane with no tab row.
 * The names are written out in literals, never read from core, so a later change to the live
 * constants cannot change what an upgrade stores.
 */

const log = createLogger("layout");

const DIRECTIONS = ["horizontal", "vertical"];
const HEADERS = ["top", "bottom", "left", "right"];
// Splits and layout tabs a tree may nest, as the layout normalizer allowed when this migration was written
const MAX_DEPTH = 12;

type MigrationDatabase = Parameters<Migration["up"]>[0];

/** Create `surface_nodes`; the migration and the hand-built schema of the tests share it. */
export async function createSurfaceNodesTable(db: MigrationDatabase): Promise<void> {
  await sql`
    CREATE TABLE surface_nodes (
      id TEXT PRIMARY KEY,
      surface_id TEXT NOT NULL REFERENCES surfaces (id) ON DELETE CASCADE,
      parent_id TEXT,
      position INTEGER NOT NULL CHECK (position >= 0),
      kind TEXT NOT NULL,
      dir TEXT,
      header TEXT,
      title TEXT CHECK (title IS NULL OR length(title) > 0),
      active_id TEXT,
      pane_id TEXT,
      UNIQUE (id, surface_id),
      UNIQUE (pane_id),
      UNIQUE (parent_id, position),
      FOREIGN KEY (parent_id, surface_id) REFERENCES surface_nodes (id, surface_id) ON DELETE CASCADE,
      FOREIGN KEY (pane_id, surface_id) REFERENCES panes (id, surface_id) ON DELETE CASCADE
        DEFERRABLE INITIALLY DEFERRED,
      CHECK (parent_id IS NOT NULL OR kind IN ('split', 'stack')),
      CHECK (
        (kind = 'split'
          AND dir IS NOT NULL AND dir IN ('horizontal', 'vertical')
          AND header IS NULL AND title IS NULL AND active_id IS NULL AND pane_id IS NULL)
        OR (kind = 'stack'
          AND dir IS NULL AND title IS NULL AND pane_id IS NULL AND active_id IS NOT NULL
          AND (header IS NULL OR header IN ('top', 'bottom', 'left', 'right')))
        OR (kind = 'pane-tab'
          AND dir IS NULL AND header IS NULL AND active_id IS NULL
          AND pane_id IS NOT NULL AND id = pane_id)
        OR (kind = 'layout-tab'
          AND dir IS NULL AND header IS NULL AND active_id IS NULL AND pane_id IS NULL)
      )
    )
  `.execute(db);
  await sql`
    CREATE UNIQUE INDEX surface_nodes_one_root ON surface_nodes (surface_id) WHERE parent_id IS NULL
  `.execute(db);
  await sql`CREATE INDEX surface_nodes_surface ON surface_nodes (surface_id)`.execute(db);
}

interface NodeValues {
  id: string;
  surface_id: string;
  parent_id: string | null;
  position: number;
  kind: "split" | "stack" | "pane-tab" | "layout-tab";
  dir: string | null;
  header: string | null;
  title: string | null;
  active_id: string | null;
  pane_id: string | null;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : null;
}

function stringOf(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function nodeId(): string {
  return `n_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
}

class CorruptTree extends Error {}

/** Turns one stored tree into node rows; a tree that is not one throws `CorruptTree`. */
class TreeConverter {
  readonly rows: NodeValues[] = [];
  private readonly keys = new Set<string>();
  private readonly droppedKeys = new Set<string>();

  constructor(
    private readonly surfaceId: string,
    private readonly ownPanes: ReadonlySet<string>,
    private readonly takenKeys: ReadonlySet<string>,
  ) {}

  /** The tab keys this tree holds. */
  get usedKeys(): ReadonlySet<string> {
    return this.keys;
  }

  // Add the rows of a node; false when it ended up empty and left no rows
  node(value: unknown, parent: string | null, position: number, depth = 0): boolean {
    if (depth > MAX_DEPTH) throw new CorruptTree("the tree is too deeply nested");
    const body = record(value);
    if (!body) throw new CorruptTree("a node is not an object");
    if (body.type === "split") return this.split(body, parent, position, depth);
    if (body.type === "stack") return this.stack(body, parent, position, depth);
    throw new CorruptTree("a node is neither a split nor a stack");
  }

  private split(
    body: Record<string, unknown>,
    parent: string | null,
    position: number,
    depth: number,
  ): boolean {
    const dir = DIRECTIONS.find((candidate) => candidate === body.dir);
    if (dir === undefined) throw new CorruptTree("a split has no direction");
    if (!Array.isArray(body.children) || body.children.length === 0) {
      throw new CorruptTree("a split has no children");
    }
    const id = nodeId();
    const at = this.rows.length;
    this.rows.push(this.values(id, parent, position, "split", { dir }));
    let kept = 0;
    for (const child of body.children) if (this.node(child, id, kept, depth + 1)) kept += 1;
    if (kept === 0) {
      this.rows.splice(at);
      return false;
    }
    return true;
  }

  private stack(
    body: Record<string, unknown>,
    parent: string | null,
    position: number,
    depth: number,
  ): boolean {
    if (!Array.isArray(body.tabs) || body.tabs.length === 0) {
      throw new CorruptTree("a stack has no tabs");
    }
    const header =
      body.header === undefined ? null : HEADERS.find((candidate) => candidate === body.header);
    if (header === undefined) throw new CorruptTree("a stack header is not an edge");
    const wanted = stringOf(body.active);
    if (wanted === null) throw new CorruptTree("a stack has no active tab");
    const id = nodeId();
    const at = this.rows.length;
    this.rows.push(this.values(id, parent, position, "stack", { header, active_id: wanted }));
    const keys: string[] = [];
    for (const tab of body.tabs) {
      const key = this.tab(tab, id, keys.length, depth);
      if (key !== null) keys.push(key);
    }
    const [first] = keys;
    if (first === undefined) {
      this.rows.splice(at);
      return false;
    }
    // The active tab named a tab this tree never had: corrupt. One that was dropped: the first shows.
    if (!keys.includes(wanted)) {
      if (!this.droppedKeys.has(wanted))
        throw new CorruptTree("a stack's active tab is not its tab");
      const row = this.rows[at];
      if (row) row.active_id = first;
    }
    return true;
  }

  // Add the rows of a tab and return its key, or null when the tab was dropped
  private tab(value: unknown, stack: string, position: number, depth: number): string | null {
    const body = record(value);
    if (!body) throw new CorruptTree("a tab is not an object");
    const title = body.title === undefined ? null : stringOf(body.title);
    if (body.title !== undefined && title === null) throw new CorruptTree("a tab title is empty");
    const pane = stringOf(body.pane);
    if (pane !== null) {
      if (!this.claim(pane)) return this.drop(pane);
      this.rows.push(this.values(pane, stack, position, "pane-tab", { title, pane_id: pane }));
      return pane;
    }
    const id = stringOf(body.id);
    if (id === null || body.layout === undefined) throw new CorruptTree("a tab names no pane");
    this.claimLayoutTab(id);
    const at = this.rows.length;
    this.rows.push(this.values(id, stack, position, "layout-tab", { title }));
    if (this.node(body.layout, id, 0, depth + 1)) return id;
    this.rows.splice(at);
    this.keys.delete(id);
    return this.drop(id);
  }

  private drop(key: string): null {
    this.droppedKeys.add(key);
    return null;
  }

  // A pane tab is kept only for a pane of this surface; a repeated key makes the tree corrupt
  private claim(pane: string): boolean {
    if (!this.ownPanes.has(pane)) return false;
    this.claimLayoutTab(pane);
    return true;
  }

  private claimLayoutTab(key: string): void {
    if (this.keys.has(key) || this.takenKeys.has(key)) {
      throw new CorruptTree(`tab ${key} is held more than once`);
    }
    this.keys.add(key);
  }

  private values(
    id: string,
    parent: string | null,
    position: number,
    kind: NodeValues["kind"],
    columns: Partial<NodeValues>,
  ): NodeValues {
    return {
      id,
      surface_id: this.surfaceId,
      parent_id: parent,
      position,
      kind,
      dir: null,
      header: null,
      title: null,
      active_id: null,
      pane_id: null,
      ...columns,
    };
  }
}

export const Migration0018: Migration = {
  async up(db) {
    const wasOn = await foreignKeysOn(db);
    await sql`PRAGMA foreign_keys = OFF`.execute(db);
    if (await foreignKeysOn(db)) {
      throw new Error(
        "foreign keys cannot be turned off here: the pane table is rebuilt with them off",
      );
    }
    try {
      await db.transaction().execute(async (trx) => {
        await sql`ALTER TABLE surfaces ADD COLUMN layout_error TEXT`.execute(trx);
        await sql`
          CREATE TABLE panes_next (
            id TEXT PRIMARY KEY,
            surface_id TEXT NOT NULL REFERENCES surfaces (id) ON DELETE CASCADE,
            type TEXT NOT NULL,
            title TEXT,
            config TEXT NOT NULL DEFAULT '{}',
            sort INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            opened_by TEXT REFERENCES panes (id) ON DELETE SET NULL,
            UNIQUE (id, surface_id)
          )
        `.execute(trx);
        await sql`
          INSERT INTO panes_next
            (id, surface_id, type, title, config, sort, created_at, updated_at, opened_by)
          SELECT id, surface_id, type, title, config, sort, created_at, updated_at, opened_by
          FROM panes
        `.execute(trx);
        await sql`DROP TABLE panes`.execute(trx);
        await sql`ALTER TABLE panes_next RENAME TO panes`.execute(trx);
        await createSurfaceNodesTable(trx);

        const surfaces = await sql<{ id: string; root: string | null }>`
          SELECT id, root FROM surfaces ORDER BY id
        `.execute(trx);
        const panes = await sql<{ id: string; surface_id: string }>`
          SELECT id, surface_id FROM panes
        `.execute(trx);
        const panesOf = new Map<string, Set<string>>();
        for (const pane of panes.rows) {
          const own = panesOf.get(pane.surface_id) ?? new Set<string>();
          own.add(pane.id);
          panesOf.set(pane.surface_id, own);
        }
        const taken = new Set<string>();
        for (const surface of surfaces.rows) {
          if (surface.root === null) continue;
          const converter = new TreeConverter(
            surface.id,
            panesOf.get(surface.id) ?? new Set<string>(),
            taken,
          );
          try {
            converter.node(JSON.parse(surface.root), null, 0);
          } catch (error) {
            if (!(error instanceof CorruptTree || error instanceof SyntaxError)) throw error;
            log.error(
              `layout of surface ${surface.id} is unreadable and was not converted: ${error.message}; its panes stay on the surface with no tab until it is reset`,
            );
            await sql`
              UPDATE surfaces SET layout_error = ${error.message} WHERE id = ${surface.id}
            `.execute(trx);
            continue;
          }
          for (const key of converter.usedKeys) taken.add(key);
          for (const row of converter.rows)
            await sql`
            INSERT INTO surface_nodes
              (id, surface_id, parent_id, position, kind, dir, header, title, active_id, pane_id)
            VALUES (${row.id}, ${row.surface_id}, ${row.parent_id}, ${row.position}, ${row.kind},
              ${row.dir}, ${row.header}, ${row.title}, ${row.active_id}, ${row.pane_id})
          `.execute(trx);
        }
        await sql`ALTER TABLE surfaces DROP COLUMN root`.execute(trx);
        // Only the tables this migration rewrites: a break elsewhere is not its to stop on
        const brokenPanes = await sql`PRAGMA foreign_key_check(panes)`.execute(trx);
        const brokenNodes = await sql`PRAGMA foreign_key_check(surface_nodes)`.execute(trx);
        if (brokenPanes.rows.length > 0 || brokenNodes.rows.length > 0) {
          throw new Error("converting layouts to rows left rows that reference a missing key");
        }
      });
    } finally {
      if (wasOn) await sql`PRAGMA foreign_keys = ON`.execute(db);
    }
  },
};

async function foreignKeysOn(db: MigrationDatabase): Promise<boolean> {
  const pragma = await sql<{ foreign_keys: number }>`PRAGMA foreign_keys`.execute(db);
  return pragma.rows[0]?.foreign_keys === 1;
}
