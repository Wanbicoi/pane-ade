import type { Composition } from "@pane-ade/composition/server";
import type { ConfigService } from "@pane-ade/config";
import { readDockConfig } from "@pane-ade/core";
import { ViewStore } from "@pane-ade/layout";
import type { DisposableStore, ServerManifest, ServiceRegistry } from "@pane-ade/sdk/server";
import { FileWatcher } from "@pane-ade/workspace";
import { type ApplicationServices, createApplication } from "../app.ts";
import type { PanePackageRuntime } from "../panes.ts";
import type { PaneAdeServices } from "../services.ts";
import type { Contributions } from "./contributions.ts";
import type { OpenedServices } from "./database.ts";

interface AssembleServicesOptions {
  opened: OpenedServices;
  composition: Composition;
  configService: ConfigService;
  registry: ServiceRegistry;
  contributions: Contributions;
  started: readonly ServerManifest<unknown>[];
  panes?: PanePackageRuntime;
  disposers: DisposableStore;
}

// @unit server.assemble-services Build the application layer and the service bag over a boot
// The dispose closure keeps the started manifests and the disposer
// store, so shutdown follows the same order as the boot.
export function assembleServices(options: AssembleServicesOptions): PaneAdeServices {
  const { opened, composition, configService } = options;
  // @call workspace.path-host Find the host a workspace's files are on
  const fileWatcher = new FileWatcher((workspaceId) => opened.workspaces.host(workspaceId));
  const views = new ViewStore();
  const appServices: ApplicationServices = {
    operations: opened.operations,
    workspaces: opened.workspaces,
    surfaces: opened.surfaces,
    layout: opened.layout,
    dock: opened.dock,
    composition,
    dockConfig: () => readDockConfig(configService.current().sections),
    paneRuntimes: options.contributions.paneRuntimes,
    paneCloseHooks: [
      ...options.contributions.paneCloseHooks,
      // @call workspace.forget-file-pane Stop watching the files of a closed pane
      async (pane) => fileWatcher.forgetPane(pane.id),
      // @call layout.view-forget Forget the view state of a closed pane
      async (pane) => views.forgetPane(pane.id),
    ],
  };
  return {
    ...appServices,
    db: opened.db,
    hosts: opened.hosts,
    fileWatcher,
    views,
    registry: options.registry,
    routes: options.contributions.routes,
    panePublishers: options.contributions.publishers,
    application: createApplication(appServices),
    async dispose() {
      // NOTE: Sequential: teardown follows boot order, and a disposer may free what a
      // later pane's own dispose still reads.
      for (const manifest of options.started) await manifest.dispose?.();
      await options.panes?.dispose();
      options.disposers.dispose();
      // @call workspace.dispose-file-watcher Close the file watches
      await fileWatcher.dispose();
      // The helpers on other hosts stop what they started when their connection ends.
      opened.hosts.dispose();
    },
  };
}
