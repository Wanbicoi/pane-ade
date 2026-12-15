import type { Pane, PaneAdeConfig } from "@pane-ade/core";
import type { PaneAdeDatabase } from "@pane-ade/db";
import type { LayoutService } from "@pane-ade/layout";
import type {
  PanePublisher,
  PaneRuntime,
  ServerManifest,
  ServerRoute,
  ServiceRegistry,
} from "@pane-ade/sdk/server";
import type { WorkspaceService } from "@pane-ade/workspace";
import type { PanePackageRuntime } from "../panes.ts";

interface ContributionDeps {
  db: PaneAdeDatabase;
  workspaces: WorkspaceService;
  layout: LayoutService;
  config: PaneAdeConfig;
}

export interface Contributions {
  routes: readonly ServerRoute[];
  publishers: readonly PanePublisher[];
  paneRuntimes: Readonly<Record<string, PaneRuntime>>;
  paneCloseHooks: readonly ((pane: Pane) => Promise<void>)[];
}

interface CollectContributionsOptions {
  started: readonly ServerManifest<unknown>[];
  deps: ContributionDeps;
  registry: ServiceRegistry;
  fileRoutes: readonly ServerRoute[];
  paneCloseHooks: readonly ((pane: Pane) => Promise<void>)[];
  panes?: PanePackageRuntime;
}

function collect<T>(
  manifests: readonly ServerManifest<unknown>[],
  pick: (manifest: ServerManifest<unknown>) => readonly T[] | undefined,
): T[] {
  return manifests.flatMap((manifest) => pick(manifest) ?? []);
}

// @unit server.collect-contributions Collect the routes, publishers, runtimes and close hooks panes add
// The file routes are the kernel's own; a user pane adds its route
// and is bound to the same registry the built-ins use.
export function collectContributions(options: CollectContributionsOptions): Contributions {
  const scoped = (manifest: ServerManifest<unknown>) =>
    options.registry.scope(manifest.id, manifest);
  const paneRoutes = collect(options.started, (manifest) =>
    manifest.routes?.(options.deps, scoped(manifest)),
  );
  const publishers = collect(options.started, (manifest) =>
    manifest.publishers?.(options.deps, scoped(manifest)),
  );
  const paneRuntimes = collect(options.started, (manifest) =>
    manifest.paneRuntimes?.(options.deps, scoped(manifest)),
  );
  const panePackageCloseHooks = collect(options.started, (manifest) =>
    manifest.onPaneClose?.(options.deps, scoped(manifest)),
  ).map((handler) => (pane: Pane) => Promise.resolve(handler(pane.id)));

  const routes: ServerRoute[] = [
    ...options.fileRoutes,
    ...paneRoutes,
    ...(options.panes ? [options.panes.route] : []),
  ];
  options.panes?.bindWorkspaces(options.deps.workspaces, options.deps.config.database);
  options.panes?.bindServices(options.registry);
  return {
    routes,
    publishers,
    paneRuntimes: Object.fromEntries(paneRuntimes.map((runtime) => [runtime.type, runtime])),
    paneCloseHooks: [...options.paneCloseHooks, ...panePackageCloseHooks],
  };
}
