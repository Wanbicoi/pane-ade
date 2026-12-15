import {
  type DockSide,
  type DockSurface,
  dockSurfaceId,
  dockSurfacesOf,
  type FloatGeometry,
  type LayoutDir,
  type LayoutNode,
  newFloatSurfaceId,
  type Pane,
  type PaneDropZone,
  type PaneRegistry,
  type StackHeader,
} from "@pane-ade/core";
import {
  openPaneDatabase,
  type PaneAdeDatabase,
  type PaneAdeExecutor,
  type WorkspaceOperation,
} from "@pane-ade/db";
import { DockService } from "./dock.ts";
import { DOCK_SCOPES, FLOAT_ORDER_SCOPE, LayoutService } from "./index.ts";
import { createSurfaceNodesTable } from "./migrations/0018_surface_rows.ts";
import { KeyedMutex } from "./mutex.ts";
import { WorkspaceOperations } from "./operations.ts";
import {
  type DuplicateInput,
  type MoveOptions,
  type MoveTarget,
  SurfaceService,
} from "./surface.ts";
import { replaceTreeIn } from "./surface-nodes.ts";

/** The tables a layout test needs, with the workspaces `w_1` and `w_2`; hand-built, like the tests' own schemas. */
export async function createTestTables(db: PaneAdeDatabase): Promise<void> {
  await db.schema
    .createTable("workspaces")
    .addColumn("id", "text", (col) => col.primaryKey())
    .addColumn("name", "text", (col) => col.notNull())
    .addColumn("host", "text", (col) => col.notNull().defaultTo("local"))
    .addColumn("path", "text", (col) => col.notNull())
    .addColumn("created_at", "integer", (col) => col.notNull())
    .addColumn("updated_at", "integer", (col) => col.notNull())
    .execute();
  await db.schema
    .createTable("surfaces")
    .addColumn("id", "text", (col) => col.primaryKey())
    .addColumn("kind", "text", (col) => col.notNull())
    .addColumn("side", "text")
    .addColumn("size", "integer")
    .addColumn("collapsed", "integer")
    .addColumn("ord", "integer")
    .addColumn("dx", "integer")
    .addColumn("dy", "integer")
    .addColumn("width", "integer")
    .addColumn("height", "integer")
    .addColumn("z", "integer")
    .addColumn("layout_error", "text")
    .execute();
  await db.schema
    .createTable("panes")
    .addColumn("id", "text", (col) => col.primaryKey())
    .addColumn("surface_id", "text", (col) =>
      col.notNull().references("surfaces.id").onDelete("cascade"),
    )
    .addColumn("type", "text", (col) => col.notNull())
    .addColumn("title", "text")
    .addColumn("config", "text", (col) => col.notNull().defaultTo("{}"))
    .addColumn("sort", "integer", (col) => col.notNull().defaultTo(0))
    .addColumn("opened_by", "text", (col) => col.references("panes.id").onDelete("set null"))
    .addColumn("created_at", "integer", (col) => col.notNull())
    .addColumn("updated_at", "integer", (col) => col.notNull())
    .addUniqueConstraint("panes_id_surface_id", ["id", "surface_id"])
    .execute();
  await createSurfaceNodesTable(db);
  await createMobileViewsTable(db);
  for (const id of ["w_1", "w_2"]) {
    await db
      .insertInto("workspaces")
      .values({ id, name: id, path: `/${id}`, created_at: 1, updated_at: 1 })
      .execute();
  }
}

/** The tables the surfaces migration replaced; migration tests of that era open their database under it. */
export interface LegacySchema {
  layout: { workspace_id: string; root: string };
  dock: { id: string; root: string };
}

/** An empty in-memory database typed with the tables that existed before surfaces. */
export function openLegacyDatabase() {
  return openPaneDatabase<LegacySchema>(":memory:");
}

/** The table a closed pane is pruned from; tests that build their schema by hand create it too. */
export async function createMobileViewsTable(db: PaneAdeDatabase): Promise<void> {
  await db.schema
    .createTable("mobile_views")
    .addColumn("workspace_id", "text", (col) => col.primaryKey())
    .addColumn("view", "text", (col) => col.notNull())
    .execute();
}

/** The pane ids a stack holds as its own tabs, in tab order; none for no stack. */
export function paneIdsIn(
  stack: { tabs: readonly ({ pane: string } | { id: string })[] } | null | undefined,
): string[] {
  return (stack?.tabs ?? []).flatMap((tab) => ("pane" in tab ? [tab.pane] : []));
}

/** Insert a pane row as an older database would hold it, creating its workspace surface when missing. */
export async function insertPaneRow(
  db: PaneAdeDatabase,
  row: { id: string; surfaceId: string; type: string; config?: string },
): Promise<void> {
  const exists = await db
    .selectFrom("surfaces")
    .select("id")
    .where("id", "=", row.surfaceId)
    .executeTakeFirst();
  if (!exists) {
    await db
      .insertInto("surfaces")
      .values({
        id: row.surfaceId,
        kind: "workspace",
        side: null,
        size: null,
        collapsed: null,
        ord: null,
      })
      .execute();
  }
  await db
    .insertInto("panes")
    .values({
      id: row.id,
      surface_id: row.surfaceId,
      type: row.type,
      config: row.config ?? "{}",
      sort: 1,
      created_at: 1,
      updated_at: 1,
    })
    .execute();
}

/** Store a tree on a surface as its rows, skipping the normalizer: the panes must exist. */
export async function setStoredRoot(
  db: PaneAdeDatabase,
  surfaceId: string,
  root: LayoutNode | null,
): Promise<void> {
  await replaceTreeIn(db, surfaceId, root);
}

/** Leave a surface with rows that make no tree: a stack that holds no tab. */
export async function corruptStoredTree(db: PaneAdeDatabase, surfaceId: string): Promise<void> {
  await replaceTreeIn(db, surfaceId, null);
  await db
    .insertInto("surface_nodes")
    .values({
      id: `broken_${surfaceId}`,
      surface_id: surfaceId,
      parent_id: null,
      position: 0,
      kind: "stack",
      active_id: "nothing",
    })
    .execute();
}

/** Leave a surface as the surfaces migration leaves one whose stored tree it could not convert: no rows, a reason. */
export async function markUnreadableTree(
  db: PaneAdeDatabase,
  surfaceId: string,
  reason: string,
): Promise<void> {
  await replaceTreeIn(db, surfaceId, null);
  await db
    .updateTable("surfaces")
    .set({ layout_error: reason })
    .where("id", "=", surfaceId)
    .execute();
}

/** The rows of every surface as stored, in a fixed order; two reads are equal when nothing changed. */
export async function storedNodes(db: PaneAdeDatabase): Promise<string> {
  const rows = await db
    .selectFrom("surface_nodes")
    .selectAll()
    .orderBy("surface_id")
    .orderBy("id")
    .execute();
  return JSON.stringify(rows);
}

/** The dock's sides in priority order, as stored. */
export async function dockSides(surfaces: SurfaceService): Promise<DockSurface[]> {
  return dockSurfacesOf((await surfaces.readAll()).map((read) => read.surface));
}

/** The tree one surface stores. */
export async function rootOf(
  surfaces: SurfaceService,
  surfaceId: string,
): Promise<LayoutNode | null> {
  return (await surfaces.get(surfaceId))?.root ?? null;
}

/**
 * The services over one test database, with each surface edit wrapped as the one operation a
 * caller runs: it locks the pane's surface and runs in one transaction.
 */
export function createTestServices(
  db: PaneAdeDatabase,
  registry: PaneRegistry,
  now: () => number = Date.now,
) {
  const operations = new WorkspaceOperations(db, new KeyedMutex());
  const surfaces = new SurfaceService(db, registry, now);
  const layout = new LayoutService(db, registry, operations, surfaces, now);
  const dockService = new DockService(db, layout, surfaces, registry, operations);

  const on = async <T>(
    paneId: string,
    task: (op: WorkspaceOperation, ex: PaneAdeExecutor, pane: Pane) => Promise<T>,
    missing: T,
  ): Promise<T> => {
    const pane = await layout.getPane(paneId);
    if (!pane) return missing;
    return operations.run([pane.surfaceId], (op) => op.transaction((trx) => task(op, trx, pane)));
  };

  const edits = {
    splitPane: (paneId: string, dir: LayoutDir, input: DuplicateInput = {}) =>
      on(paneId, (op, ex) => surfaces.splitIn(op, ex, paneId, dir, input), null),
    addTab: (paneId: string, input: DuplicateInput = {}) =>
      on(paneId, (op, ex) => surfaces.addTabIn(op, ex, paneId, input), null),
    activatePane: (paneId: string) =>
      on(paneId, (op, ex) => surfaces.activateIn(op, ex, paneId), false),
    moveTab: (paneId: string, delta: 1 | -1) =>
      on(paneId, (op, ex) => surfaces.moveTabIn(op, ex, paneId, delta), false),
    setStackHeader: (paneId: string, header: StackHeader | null) =>
      on(paneId, (op, ex) => surfaces.setHeaderIn(op, ex, paneId, header), false),
    renameTab: (paneId: string, title: string | undefined) =>
      on(paneId, (op, ex) => surfaces.renameTabIn(op, ex, paneId, title), false),
    renameLayoutTab: (paneId: string, title: string | null) =>
      on(paneId, (op, ex) => surfaces.renameLayoutTabIn(op, ex, paneId, title), false),
    unnestPane: (paneId: string) =>
      on(paneId, (op, ex) => surfaces.unnestIn(op, ex, paneId), false),
  };

  const movePane = async (
    paneId: string,
    target: MoveTarget,
    options: MoveOptions = {},
  ): Promise<boolean> => {
    const pane = await layout.getPane(paneId);
    if (!pane) return false;
    const beside = "targetId" in target ? await layout.getPane(target.targetId) : null;
    const destination = beside ? beside.surfaceId : "surfaceId" in target ? target.surfaceId : "";
    return operations.run([pane.surfaceId, destination], (op) =>
      op.transaction((trx) => surfaces.movePaneIn(op, trx, paneId, target, options)),
    );
  };

  const moveToFloat = async (paneId: string, options: MoveOptions = {}): Promise<string | null> => {
    const pane = await layout.getPane(paneId);
    if (!pane) return null;
    const floatId = newFloatSurfaceId();
    const moved = await operations.run([pane.surfaceId, floatId, FLOAT_ORDER_SCOPE], (op) =>
      op.transaction((trx) => surfaces.moveToFloatIn(op, trx, paneId, floatId, options)),
    );
    return moved ? floatId : null;
  };

  const dockPanes = async (): Promise<Pane[]> =>
    (await Promise.all(DOCK_SCOPES.map((id) => layout.listPanes(id)))).flat();

  /** The dock as the tests read it: its sides repaired, and a drop named by side or by pane. */
  const dock = {
    seed: dockService.seed.bind(dockService),
    reset: dockService.reset.bind(dockService),
    setSize: dockService.setSize.bind(dockService),
    setCollapsed: dockService.setCollapsed.bind(dockService),
    toggleCollapse: dockService.toggleCollapse.bind(dockService),
    heal: dockService.heal.bind(dockService),
    panes: dockPanes,
    async get(): Promise<{ sides: DockSurface[] }> {
      await dockService.heal();
      return { sides: await dockSides(surfaces) };
    },
    placePane: (
      paneId: string,
      target: { side: DockSide } | { targetId: string; zone: PaneDropZone },
      options: MoveOptions = {},
    ) =>
      movePane(
        paneId,
        "side" in target ? { surfaceId: dockSurfaceId(target.side) } : target,
        options,
      ),
    activatePane: edits.activatePane,
    moveTab: edits.moveTab,
    setHeader: edits.setStackHeader,
    addTab: edits.addTab,
    onChange: (listener: () => void) => surfaces.onChange(listener),
  };

  return {
    operations,
    surfaces,
    layout,
    dock,
    dockPanes,
    createPane: layout.createPane.bind(layout),
    getPane: layout.getPane.bind(layout),
    listPanes: layout.listPanes.bind(layout),
    updatePane: layout.updatePane.bind(layout),
    renamePane: layout.renamePane.bind(layout),
    /** Delete a pane and its tab as the app's close does after its hooks. */
    removePane: (paneId: string) =>
      on(paneId, (op, ex) => layout.removePaneIn(op, ex, paneId), undefined),
    applyMobileAction: layout.applyMobileAction.bind(layout),
    getMobileView: layout.getMobileView.bind(layout),
    listMobileViews: layout.listMobileViews.bind(layout),
    getLayout: (surfaceId: string) => rootOf(surfaces, surfaceId),
    onChange: (listener: (surfaceId: string) => void) => surfaces.onChange(listener),
    resetLayout: (surfaceId: string) =>
      operations.run([surfaceId], (op) =>
        op.transaction((trx) => surfaces.resetIn(op, trx, surfaceId)),
      ),
    ...edits,
    movePane,
    moveToFloat,
    setGeometry: (surfaceId: string, geometry: FloatGeometry) =>
      operations.run([surfaceId], (op) =>
        op.transaction((trx) => surfaces.setGeometryIn(op, trx, surfaceId, geometry)),
      ),
    raise: (surfaceId: string) =>
      operations.run([surfaceId, FLOAT_ORDER_SCOPE], (op) =>
        op.transaction((trx) => surfaces.raiseIn(op, trx, surfaceId)),
      ),
    setRoot: (surfaceId: string, root: LayoutNode | null) =>
      operations.run([surfaceId], (op) =>
        op.transaction((trx) => surfaces.setRootIn(op, trx, surfaceId, root)),
      ),
  };
}
