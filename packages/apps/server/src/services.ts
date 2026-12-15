import {
  type Composition,
  createComposition,
  readFilesMaxBytes,
} from "@pane-ade/composition/server";
import type { ConfigService } from "@pane-ade/config";
import type { HostLookup, Pane } from "@pane-ade/core";
import type { PaneAdeDatabase } from "@pane-ade/db";
import type { ViewStore } from "@pane-ade/layout";
import type { PanePublisher, ServerRoute, ServiceRegistry } from "@pane-ade/sdk/server";
import { DisposableStore } from "@pane-ade/sdk/server";
import type { FileWatcher } from "@pane-ade/workspace";
import type { Application, ApplicationServices } from "./app.ts";
import { createFileRoutes } from "./files.ts";
import type { PanePackageRuntime } from "./panes.ts";
import { assembleServices } from "./services/assembly.ts";
import { collectContributions } from "./services/contributions.ts";
import { openServices } from "./services/database.ts";
import { startPanes } from "./services/panes.ts";
import { startProviders } from "./services/providers.ts";

export interface PaneAdeServices extends ApplicationServices {
  db: PaneAdeDatabase;
  hosts: HostLookup;
  /** Watches the files panes show; `live-sync` forwards its changes as `file.changed`. */
  fileWatcher: FileWatcher;
  /** Each pane's live view state; `live-sync` forwards its changes as `state.view`. */
  views: ViewStore;
  registry: ServiceRegistry;
  composition: Composition;
  routes: readonly ServerRoute[];
  panePublishers: readonly PanePublisher[];
  application: Application;
  dispose(): Promise<void>;
}

// @unit server.create-services Create the pane services
// The composition is the boot's own value; it is never read from
// module state, so two stacks in one process stay independent.
export async function createServices(
  configService: ConfigService,
  panes?: PanePackageRuntime,
  composition: Composition = panes?.composition ?? createComposition(),
): Promise<PaneAdeServices> {
  // @call server.open-services Open the database and kernel services
  const opened = await openServices(configService, composition);
  const paneCloseHooks: ((pane: Pane) => Promise<void>)[] = [];
  const disposers = new DisposableStore();

  let built: PaneAdeServices | null = null;
  // @call server.start-providers Start the declared providers
  const { registry, started } = await startProviders({
    configService,
    config: opened.config,
    ...(panes ? { panes } : {}),
    composition,
    db: opened.db,
    workspaces: opened.workspaces,
    disposers,
    kernel: () => {
      if (!built)
        throw new Error("the kernel service was called before services finished starting");
      return built;
    },
  });
  // @call server.start-panes Activate the started panes
  await startPanes({ started, db: opened.db, disposers, paneCloseHooks });

  // @call server.file-routes Contribute file content routes
  const fileRoutes = createFileRoutes(opened.workspaces, () =>
    readFilesMaxBytes(configService.current().sections),
  );
  // @call server.collect-contributions Collect pane contributions
  const contributions = collectContributions({
    started,
    deps: {
      db: opened.db,
      workspaces: opened.workspaces,
      layout: opened.layout,
      config: opened.config,
    },
    registry,
    fileRoutes,
    paneCloseHooks,
    ...(panes ? { panes } : {}),
  });

  // @call server.assemble-services Assemble the service bag
  built = assembleServices({
    opened,
    composition,
    configService,
    registry,
    contributions,
    started,
    ...(panes ? { panes } : {}),
    disposers,
  });
  return built;
}

// @unit server.bootstrap Bootstrap first-run state
// Creates the first workspace from the launch directory, with an empty layout.
export async function bootstrap(services: PaneAdeServices, cwd: string): Promise<void> {
  // @call workspace.list List workspaces
  const existing = await services.workspaces.list();
  if (existing.length > 0) return;

  const app = services.application;
  // @call server.app-add-workspace Add the first workspace
  const workspace = await app.addWorkspace(cwd);
  // @call server.app-activate-workspace Activate workspace
  await app.activateWorkspace(workspace.id);
}

// @unit server.shutdown-services Shut down services
export async function shutdownServices(services: PaneAdeServices): Promise<void> {
  await services.dispose();
  await services.db.destroy();
}
