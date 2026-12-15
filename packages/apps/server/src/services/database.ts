import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Composition } from "@pane-ade/composition/server";
import {
  MIGRATIONS,
  readDefaultHost,
  readHosts,
  readRecentLimit,
} from "@pane-ade/composition/server";
import type { ConfigService } from "@pane-ade/config";
import { type HostLookup, type PaneAdeConfig, readDockConfig } from "@pane-ade/core";
import { migrate, openDatabase, type PaneAdeDatabase } from "@pane-ade/db";
import { createConfiguredHostLookup } from "@pane-ade/host";
import {
  DockService,
  KeyedMutex,
  LayoutService,
  SurfaceService,
  WorkspaceOperations,
} from "@pane-ade/layout";
import { WorkspaceService } from "@pane-ade/workspace";

export interface OpenedServices {
  config: PaneAdeConfig;
  db: PaneAdeDatabase;
  operations: WorkspaceOperations;
  hosts: HostLookup & { dispose(): void };
  workspaces: WorkspaceService;
  surfaces: SurfaceService;
  layout: LayoutService;
  dock: DockService;
}

// @unit server.pane-data-root Choose where pane processes keep their files
export function paneDataRoot(database: string): string {
  return database === ":memory:"
    ? join(tmpdir(), "pane-ade-panes")
    : join(dirname(database), "panes");
}

// @unit server.open-services Open the database and build the kernel services
// The dock is seeded from config on first run; an upgraded install
// keeps the panes the old edge bars held.
export async function openServices(
  configService: ConfigService,
  composition: Composition,
): Promise<OpenedServices> {
  const config = configService.current();
  // @call db.open-database Open database
  const db = openDatabase(config.database);
  // @call db.migrate Run migrations
  await migrate(db, MIGRATIONS);
  const operations = new WorkspaceOperations(db, new KeyedMutex());
  // @call host.create-configured-lookup Reach the hosts the config names, when first asked
  const hosts = createConfiguredHostLookup(() => readHosts(configService.current().sections));
  const workspaces = new WorkspaceService(
    db,
    operations,
    hosts,
    Date.now,
    () => readRecentLimit(configService.current().sections),
    () => readDefaultHost(configService.current().sections),
  );
  const surfaces = new SurfaceService(db, composition.catalog.panes);
  const layout = new LayoutService(db, composition.catalog.panes, operations, surfaces);
  const dock = new DockService(db, layout, surfaces, composition.catalog.panes, operations);
  const activeWorkspaceId = await workspaces.getActiveId();
  // @call layout.dock-seed Create the dock from config on first run
  await dock.seed(readDockConfig(config.sections), {
    onSkip: (type) => {
      console.warn(
        `[pane-ade] layout.dock: pane type "${type}" is not registered, so it was not docked`,
      );
    },
    adopt: activeWorkspaceId ? { workspaceId: activeWorkspaceId } : "any",
  });
  return { config, db, operations, hosts, workspaces, surfaces, layout, dock };
}
