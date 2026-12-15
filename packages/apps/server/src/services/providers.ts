import type { Composition } from "@pane-ade/composition/server";
import type { ConfigService } from "@pane-ade/config";
import { errorMessage } from "@pane-ade/core";
import type { PaneAdeDatabase } from "@pane-ade/db";
import { KERNEL, type ServiceKey } from "@pane-ade/sdk";
import {
  bunCommandRunner,
  type CommandRunner,
  type DisposableStore,
  planServices,
  type ServerManifest,
  ServiceRegistry,
} from "@pane-ade/sdk/server";
import type { WorkspaceService } from "@pane-ade/workspace";
import { createKernelService } from "../kernel-service.ts";
import { launchPaneProcess } from "../pane-process.ts";
import type { PanePackageRuntime } from "../panes.ts";
import type { PaneAdeServices } from "../services.ts";
import { paneDataRoot } from "./database.ts";

interface StartedProviders {
  registry: ServiceRegistry;
  manifests: readonly ServerManifest<unknown>[];
  started: ServerManifest<unknown>[];
  plan: ReturnType<typeof planServices>;
}

interface StartProvidersOptions {
  configService: ConfigService;
  config: ReturnType<ConfigService["current"]>;
  panes?: PanePackageRuntime;
  composition: Composition;
  db: PaneAdeDatabase;
  workspaces: WorkspaceService;
  disposers: DisposableStore;
  now?: () => number;
  env?: Readonly<Record<string, string | undefined>>;
  runner?: CommandRunner;
  kernel: () => PaneAdeServices;
}

interface LaunchChildrenOptions {
  manifests: readonly ServerManifest<unknown>[];
  plan: ReturnType<typeof planServices>;
  config: ReturnType<ConfigService["current"]>;
  configService: ConfigService;
  panes?: PanePackageRuntime;
  workspaces: WorkspaceService;
  registry: ServiceRegistry;
  now: () => number;
  env: Readonly<Record<string, string | undefined>>;
  runner: CommandRunner;
}

interface PublishProvidersOptions {
  plan: ReturnType<typeof planServices>;
  byId: ReadonlyMap<string, ServerManifest<unknown>>;
  launched: ReadonlyMap<string, ReturnType<typeof launchPaneProcess>>;
  composition: Composition;
  configService: ConfigService;
  db: PaneAdeDatabase;
  registry: ServiceRegistry;
  disposers: DisposableStore;
}

// @unit server.start-providers Start the providers this boot's manifests declare
// Child processes start up front, then every provider is published in
// dependency order; a pane whose required service is missing is not started.
export async function startProviders(options: StartProvidersOptions): Promise<StartedProviders> {
  const registry = new ServiceRegistry();
  // NOTE: The kernel is a provider like any pane; the services object it reads is built later.
  registry.provideScoped(KERNEL, createKernelService(options.kernel));
  const manifests = options.composition.server.manifests();
  const plan = planServices(manifests, [KERNEL.id]);
  const launched = launchChildren({
    manifests,
    plan,
    config: options.config,
    configService: options.configService,
    ...(options.panes ? { panes: options.panes } : {}),
    workspaces: options.workspaces,
    registry,
    now: options.now ?? Date.now,
    env: withListenAddress(options.env ?? process.env, options.config),
    runner: options.runner ?? bunCommandRunner,
  });
  const byId = new Map(manifests.map((manifest) => [manifest.id, manifest]));
  const started = await publishProviders({
    plan,
    byId,
    launched,
    composition: options.composition,
    configService: options.configService,
    db: options.db,
    registry,
    disposers: options.disposers,
  });
  return { registry, manifests, started, plan };
}

/**
 * The children inherit the address this server listens on, so a process in one
 * (a terminal's shell) can find the control plane again. The boot's validated
 * config has it, flags included.
 * @public Tested directly; `startProviders` reaches it.
 */
export function withListenAddress(
  env: Readonly<Record<string, string | undefined>>,
  config: Pick<StartProvidersOptions["config"], "host" | "port">,
): Record<string, string | undefined> {
  return { ...env, PANE_ADE_HOST: config.host, PANE_ADE_PORT: String(config.port) };
}

function launchChildren(
  options: LaunchChildrenOptions,
): Map<string, ReturnType<typeof launchPaneProcess>> {
  const launched = new Map<string, ReturnType<typeof launchPaneProcess>>();
  for (const manifest of options.manifests) {
    if (!manifest.process || options.plan.failed.has(manifest.id)) continue;
    launched.set(
      manifest.id,
      launchPaneProcess({
        manifest,
        dataRoot: paneDataRoot(options.config.database),
        systemDatabase: options.config.database,
        workspaces: options.workspaces,
        gateway: {
          endpoint: (serviceId, consumer) => options.registry.endpoint(serviceId, consumer),
        },
        now: options.now,
        env: options.env,
        runner: options.runner,
        section: () => options.configService.current().sections[manifest.id],
        onSectionChange: (handler) => options.configService.onConfigChange(handler),
      }),
    );
  }
  return launched;
}

async function publishProviders(
  options: PublishProvidersOptions,
): Promise<ServerManifest<unknown>[]> {
  const started: ServerManifest<unknown>[] = [];
  for (const id of options.plan.order) {
    const manifest = options.byId.get(id);
    if (!manifest) continue;
    const missing = (manifest.requires ?? []).find((key) => !options.registry.has(key));
    const blocked = options.plan.failed.get(id) ?? (missing ? `requires "${missing.id}"` : null);
    if (blocked) {
      options.composition.server.fail(id, blocked);
      await options.launched.get(id)?.discard();
      continue;
    }
    try {
      await publishProvider(manifest, options);
    } catch (error) {
      options.composition.server.fail(id, errorMessage(error));
      await options.launched.get(id)?.discard();
      continue;
    }
    started.push(manifest);
  }
  return started;
}

async function publishProvider(
  manifest: ServerManifest<unknown>,
  options: PublishProvidersOptions,
): Promise<void> {
  const provided = new Set((manifest.provides ?? []).map((key) => key.id));
  const serviceContext = {
    db: options.db,
    section: <T>(name: string) =>
      // rules: TS-04 exception — a pane's config section has no static
      // type in the kernel; remove when sections carry a per-pane schema
      // at this seam.
      options.configService.current().sections[name] as T | undefined,
    provide: <T>(key: ServiceKey<T>, implementation: T) => {
      if (!provided.has(key.id)) {
        throw new Error(`pane "${manifest.id}" provided "${key.id}" without declaring it`);
      }
      options.registry.provide(key, implementation);
    },
    services: options.registry.scope(manifest.id, manifest),
    onDispose: (handler: () => void | Promise<void>) => {
      options.disposers.add(() => void handler());
    },
  };
  const childProcess = options.launched.get(manifest.id);
  if (childProcess) {
    await childProcess.publish(serviceContext);
  } else {
    await manifest.services?.(serviceContext);
  }
}
