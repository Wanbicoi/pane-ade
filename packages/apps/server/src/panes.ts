import { builtinPaneIds, createCatalog, type PaneSet } from "@pane-ade/composition";
import {
  type Composition,
  createComposition,
  createServerPaneRegistry,
  DEFAULT_USER_PANES_CONFIG,
  parseUserPanesConfig,
  type ServerPaneSet,
} from "@pane-ade/composition/server";
import { errorMessage, PaneAdeError } from "@pane-ade/core";
import { type RawConfig, readRawConfig } from "@pane-ade/core/config";
import {
  attachLogFile,
  createPaneRoute,
  diagnosticsLogPath,
  embeddedContractEntries,
  loadUserPanes,
  NO_SELECTION,
  type PaneBridge,
  type PaneProblems,
  type PaneSelection,
  reloadUserPane,
  type ServiceGateway,
  trackPaneProblems,
  type UserPane,
  type UserPaneHost,
  watchPanes,
} from "@pane-ade/loader";
import type { ServiceKey, WorkspaceLookup } from "@pane-ade/sdk";
import {
  bunCommandRunner,
  type CommandRunner,
  type ServerRoute,
  type ServiceRegistry,
} from "@pane-ade/sdk/server";

export interface PanePackageRuntime {
  host: UserPaneHost;
  problems: PaneProblems;
  configDir: string;
  safeMode: boolean;
  composition: Composition;
  route: ServerRoute;
  watch(notify: (method: string, params: unknown) => void): () => void;
  /** Reload one user pane now, as the watcher does after an edit; rejects when none has `id`. */
  reload(id: string, notify: (method: string, params: unknown) => void): Promise<readonly string[]>;
  /** Give the child processes access to workspaces once the services exist. */
  bindWorkspaces(
    workspaces: Pick<WorkspaceLookup, "list" | "resolve">,
    systemDatabase: string,
  ): void;
  /** Let child processes call the services the kernel and other panes publish. */
  bindServices(registry: ServiceRegistry): void;
  dispose(): Promise<void>;
}

interface LoadPanesOptions {
  path?: string;
  cwd?: string;
  env?: Record<string, string | undefined>;
  now?: () => number;
  runner?: CommandRunner;
  safeMode?: boolean;
}

/** @public The files of the contracts the built-in panes provide: a compiled program's written sources, else the repo's. */
export function builtinContractEntries(
  keys: ReadonlyMap<string, ServiceKey<unknown>>,
  configDir: string,
  embedded: Readonly<Record<string, string>> = embeddedContractEntries(configDir),
): Record<string, string> {
  const entries: Record<string, string> = {};
  for (const id of keys.keys()) {
    try {
      entries[id] = embedded[id] ?? Bun.resolveSync(`@pane-ade/contracts/${id}`, import.meta.dir);
    } catch {}
  }
  return entries;
}

function selectionFrom(raw: RawConfig): PaneSelection {
  const parsed = parseUserPanesConfig(raw.raw.userPanes ?? DEFAULT_USER_PANES_CONFIG);
  // NOTE: An invalid section is reported by config validation; load nothing meanwhile.
  return parsed ?? NO_SELECTION;
}

// @unit server.split-panes-by-slot Split panes into the manifests that replace a slot and those that add one
function splitBySlot<T>(
  panes: readonly UserPane[],
  manifestOf: (pane: UserPane) => T,
): { replace: Record<string, T>; add: T[] } {
  const replace: Record<string, T> = {};
  const add: T[] = [];
  for (const pane of panes) {
    const { slot } = pane.descriptor;
    if (slot === null) add.push(manifestOf(pane));
    else replace[slot] = manifestOf(pane);
  }
  return { replace, add };
}

function sharedSet(panes: readonly UserPane[]): PaneSet {
  return splitBySlot(panes, (pane) => pane.manifest);
}

function serverSet(panes: readonly UserPane[]): ServerPaneSet {
  return splitBySlot(panes, (pane) => pane.serverManifest());
}

/** The loader's "this pane changed" callback as the push message every browser reloads the pane on. */
const changed =
  (notify: (method: string, params: unknown) => void) =>
  (id: string): void =>
    notify("panes.changed", { id });

// @unit server.load-panes Load user panes and install them into the catalogs
// Runs before config validation and service creation, because user
// panes add pane types, commands, and config sections that both read.
// Panes install one by one; a collision drops only the offender and the
// built-in it targeted stays, so the app always starts.
export async function loadPanes(options: LoadPanesOptions = {}): Promise<PanePackageRuntime> {
  const env = options.env ?? process.env;
  const rawConfig = readRawConfig({ path: options.path, cwd: options.cwd, env });
  // NOTE: Before anything loads, so what the loader says about a pane that fails is in the file.
  const stopLogFile = attachLogFile(diagnosticsLogPath(rawConfig.dir));
  const problems = trackPaneProblems();
  const safeMode = options.safeMode ?? env.PANE_ADE_SAFE_MODE === "1";

  let bindBridge: (bridge: PaneBridge) => void = () => {};
  const bridge = new Promise<PaneBridge>((resolveBridge) => {
    bindBridge = resolveBridge;
  });

  let bindGateway: (gateway: ServiceGateway) => void = () => {};
  const gateway = new Promise<ServiceGateway>((resolveGateway) => {
    bindGateway = resolveGateway;
  });
  // NOTE: Read before user panes install: these are the built-ins' keys, which a slot replacement serves.
  const builtinKeys = new Map<string, ServiceKey<unknown>>(
    createServerPaneRegistry()
      .manifests()
      .flatMap((manifest) => (manifest.provides ?? []).map((key) => [key.id, key] as const)),
  );

  const host = await loadUserPanes({
    configDir: rawConfig.dir,
    builtinContracts: builtinContractEntries(builtinKeys, rawConfig.dir),
    services: () => gateway,
    builtinKey: (serviceId) => builtinKeys.get(serviceId),
    builtinIds: builtinPaneIds(),
    selection: selectionFrom(rawConfig),
    safeMode,
    bridge: () => bridge,
    now: options.now ?? Date.now,
    env,
    runner: options.runner ?? bunCommandRunner,
  });

  const accepted: UserPane[] = [];
  for (const pane of host.panes()) {
    try {
      createCatalog(sharedSet([...accepted, pane]));
      accepted.push(pane);
    } catch (error) {
      await host.drop(pane.descriptor.id, errorMessage(error));
    }
  }
  const themes = accepted.flatMap((pane) => pane.descriptor.themes);
  const stylesheets = accepted.flatMap((pane) =>
    pane.descriptor.css === undefined ? [] : [pane.descriptor.css],
  );
  const composition = createComposition({
    shared: sharedSet(accepted),
    server: serverSet(accepted),
    themes,
    stylesheets,
  });

  return {
    host,
    problems,
    configDir: rawConfig.dir,
    safeMode,
    composition,
    route: createPaneRoute(host),
    watch(notify) {
      if (env.PANE_ADE_NO_WATCH === "1") return () => {};
      return watchPanes(host, changed(notify));
    },
    // @unit server.reload-user-pane Reload the user pane with this id now
    // The on-demand twin of the watcher's reload: the same step, started by `userPane.reload`.
    async reload(id, notify) {
      const pane = host.pane(id);
      if (!pane) {
        const loaded = host.panes().map((loadedPane) => loadedPane.descriptor.id);
        throw new PaneAdeError(
          `no user pane "${id}"; loaded: ${loaded.length > 0 ? loaded.join(", ") : "none"}`,
        );
      }
      return reloadUserPane(pane, changed(notify));
    },
    bindWorkspaces(workspaces, systemDatabase) {
      bindBridge({
        listWorkspaces: () => workspaces.list(),
        resolveInWorkspace: (workspaceId, path) => workspaces.resolve(workspaceId, path),
        systemDatabasePath: async () => systemDatabase,
      });
    },
    bindServices(registry) {
      bindGateway({
        endpoint: (serviceId, consumer) => registry.endpoint(serviceId, consumer),
      });
    },
    dispose: async () => {
      await host.dispose();
      problems.stop();
      stopLogFile();
    },
  };
}
