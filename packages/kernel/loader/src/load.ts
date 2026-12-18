import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  contractCompatible,
  contractProblem,
  errorMessage,
  type PaneManifest,
  type PaneMethodSchemas,
  type ServiceContract,
  type ServiceKey,
  serviceKey,
} from "@pane-ade/sdk";
import {
  type CommandRunner,
  type ConfigSchema,
  remoteService,
  type ServerManifest,
} from "@pane-ade/sdk/server";
import { type BundleResult, bundleClient } from "./bundle.ts";
import { discoverPanes, type PaneDescriptor } from "./discover.ts";
import { undefinedIcons, undefinedIconsMessage } from "./icons.ts";
import { kernelInputs } from "./kernel-inputs.ts";
import { type ContractEntries, linkContracts, linkHostPackages } from "./links.ts";
import { readPaneConfig } from "./pane-config.ts";
import { paneLog } from "./pane-log.ts";
import {
  type PaneBridge,
  type ServiceGateway,
  type SupervisedPane,
  supervisePane,
} from "./supervisor.ts";

export interface PaneSelection {
  readonly slots: Readonly<Record<string, string>>;
  readonly disabled: readonly string[];
}

export const NO_SELECTION: PaneSelection = { slots: {}, disabled: [] };

type PaneState = "selected" | "unselected" | "disabled" | "invalid";

interface ClassifiedPane {
  descriptor: PaneDescriptor;
  state: PaneState;
  note: string | null;
}

const RESERVED_IDS = new Set(["kernel", "builtin", "_host"]);

// @unit loader.classify Decide which discovered panes the config turns on
// A pane with a `slot` loads only when the config selects it for
// that slot; a pane without one loads unless disabled. Ids that collide
// with a built-in are invalid, so replacing is always an explicit choice.
export function classifyPanes(
  descriptors: readonly PaneDescriptor[],
  builtinIds: readonly string[],
  selection: PaneSelection,
): ClassifiedPane[] {
  return descriptors.map((descriptor): ClassifiedPane => {
    const { id, slot } = descriptor;
    if (RESERVED_IDS.has(id)) return { descriptor, state: "invalid", note: `"${id}" is reserved` };
    if (selection.disabled.includes(id)) return { descriptor, state: "disabled", note: null };
    if (slot === null) {
      if (builtinIds.includes(id)) {
        return {
          descriptor,
          state: "invalid",
          note: `id "${id}" is a built-in pane; set "slot": "${id}" to replace it`,
        };
      }
      return { descriptor, state: "selected", note: null };
    }
    if (!builtinIds.includes(slot)) {
      return { descriptor, state: "invalid", note: `slot "${slot}" is not a built-in pane` };
    }
    if (selection.slots[slot] !== id) {
      return { descriptor, state: "unselected", note: `set userPanes.slots.${slot} to "${id}"` };
    }
    return { descriptor, state: "selected", note: null };
  });
}

export interface UserPane {
  readonly descriptor: PaneDescriptor;
  readonly manifest: PaneManifest;
  readonly server: SupervisedPane | null;
  readonly hasClient: boolean;
  clientCode(): Promise<BundleResult>;
  invalidate(): void;
  /**
   * Pick up edits: rebuild the client bundle and restart the server process.
   * Returns the problems found; the previous server keeps running only if it
   * was never replaced, so a failed rebuild never leaves a half-loaded pane.
   */
  reload(): Promise<string[]>;
  /**
   * Pick up an edit to the pane's own config file: the server keeps running and gets the new
   * section. A file that fails the schema keeps the last good section and returns the problem.
   */
  reloadConfig(): string[];
  /**
   * Whether the shared entry, the files beside it in `src/shared/` (`methods.ts` aside) or
   * package.json changed since this pane loaded. A reload cannot apply that edit, because the
   * kernel imported them once; only a restart of pane-ade does.
   */
  restartNeeded(): boolean;
  serverManifest(): ServerManifest<Record<string, unknown>>;
  /** The schemas the pane declared for its server methods, as of the last load or reload. */
  methodSchemas(): PaneMethodSchemas | undefined;
  /** The icon names its source uses that no built-in theme and no css of its own defines. */
  undefinedIcons(): readonly string[];
}

interface LoadOptions {
  configDir: string;
  builtinIds: readonly string[];
  selection: PaneSelection;
  safeMode: boolean;
  bridge: () => Promise<PaneBridge>;
  /** How child panes reach services; resolved lazily like `bridge`. */
  services?: () => Promise<ServiceGateway>;
  /**
   * NOTE: The key a built-in publishes under an id, so a slot replacement serves the
   * same contract and fills the same deps-bag name.
   */
  builtinKey?: (serviceId: string) => ServiceKey<unknown> | undefined;
  builtinContracts?: ContractEntries;
  /** The icon names the built-in themes define; without it, icon names are not checked. */
  builtinIcons?: ReadonlySet<string>;
  dataRoot?: string;
  now: () => number;
  env: Readonly<Record<string, string | undefined>>;
  runner: CommandRunner;
}

export interface UserPaneHost {
  panes(): readonly UserPane[];
  pane(id: string): UserPane | undefined;
  drop(id: string, reason: string): Promise<void>;
  dispose(): Promise<void>;
}

function userContractEntries(descriptors: readonly PaneDescriptor[]): ContractEntries {
  const entries: Record<string, string> = {};
  for (const descriptor of descriptors) {
    const entry = join(descriptor.dir, "src", "shared", "contract", "index.ts");
    if (!existsSync(entry)) continue;
    for (const id of descriptor.provides) entries[id] = entry;
  }
  return entries;
}

interface SharedEntry {
  manifest?: PaneManifest;
  default?: PaneManifest;
  contract?: ServiceContract;
  config?: ConfigSchema;
}

/** A pane declares its method schemas in `src/shared/methods.ts`, apart from the shared entry. */
interface MethodsEntry {
  methods?: PaneMethodSchemas;
}

// @unit loader.load-user-panes Load the user panes the config selects
// Per pane: import its shared manifest in-process, pre-bundle its
// client entry, and start its server entry in a child process. Any failure
// is recorded and the pane is skipped, so the built-in it would replace
// stays in place. Nothing a user writes can stop the app from starting.
export async function loadUserPanes(options: LoadOptions): Promise<UserPaneHost> {
  const { configDir } = options;
  const loaded = new Map<string, UserPane>();

  if (options.safeMode) {
    paneLog(null).info("safe mode: user panes are not loaded");
    return makeHost(loaded);
  }

  linkHostPackages(configDir);
  const discovered = discoverPanes(configDir);
  linkContracts(configDir, options.builtinContracts ?? {}, userContractEntries(discovered));
  const classified = classifyPanes(discovered, options.builtinIds, options.selection);

  for (const slot of Object.keys(options.selection.slots)) {
    const wanted = options.selection.slots[slot];
    if (!discovered.some((descriptor) => descriptor.id === wanted && descriptor.slot === slot)) {
      paneLog(null).warn(
        `userPanes.slots.${slot} selects "${wanted}", which was not found or does not declare slot "${slot}"; using the built-in`,
      );
    }
  }

  for (const entry of classified) {
    const { descriptor } = entry;
    if (entry.state === "invalid") {
      paneLog(descriptor.id).error(`skipped: ${entry.note}`);
      continue;
    }
    if (entry.state !== "selected") continue;
    try {
      const pane = await loadOne(descriptor, options);
      loaded.set(descriptor.id, pane);
      paneLog(descriptor.id).info(
        descriptor.slot ? `loaded, replacing built-in "${descriptor.slot}"` : "loaded",
      );
      const unknown = pane.undefinedIcons();
      if (unknown.length > 0) paneLog(descriptor.id).warn(undefinedIconsMessage(unknown));
    } catch (error) {
      paneLog(descriptor.id).error(
        `not loaded${descriptor.slot ? `; built-in "${descriptor.slot}" stays` : ""}: ${errorMessage(error)}`,
      );
    }
  }
  return makeHost(loaded);
}

async function importShared(descriptor: PaneDescriptor): Promise<SharedEntry> {
  // rules: TS-04 exception — a user pane's shared entry is imported by URL,
  // so its exports are only known at runtime; remove when the loader validates
  // the entry with a schema.
  return (await import(`${pathToFileURL(descriptor.shared).href}?v=${Date.now()}`)) as SharedEntry;
}

// The schemas live in their own file, not the shared entry: the client bundles the shared entry
// for the browser, and a schema file imports zod from the server entry of the SDK.
async function importMethods(descriptor: PaneDescriptor): Promise<PaneMethodSchemas | undefined> {
  const file = join(descriptor.dir, "src", "shared", "methods.ts");
  if (!existsSync(file)) return undefined;
  // rules: TS-04 exception — the schema file is imported by URL, so its exports are only known at runtime; remove when the loader validates the entry with a schema.
  const loaded = (await import(`${pathToFileURL(file).href}?v=${Date.now()}`)) as MethodsEntry;
  return loaded.methods;
}

async function loadOne(descriptor: PaneDescriptor, options: LoadOptions): Promise<UserPane> {
  const loadedInputs = kernelInputs(descriptor);
  const entry = await importShared(descriptor);
  let methodSchemas = await importMethods(descriptor);
  const manifest = entry.manifest ?? entry.default;
  if (!manifest || typeof manifest !== "object") {
    throw new Error(`the shared entry must export \`manifest\` (a PaneManifest)`);
  }
  if (manifest.id !== descriptor.id) {
    throw new Error(
      `manifest id "${manifest.id}" does not match package.json paneAde.id "${descriptor.id}"`,
    );
  }
  const refused = contractProblem(manifest.contract);
  if (refused !== null) throw new Error(`the manifest ${refused}`);
  let section = readPaneConfig(descriptor.dir, entry.config);

  let cachedClient: Promise<BundleResult> | null = null;
  const clientEntry = descriptor.client;
  const buildClient = (): Promise<BundleResult> => {
    if (clientEntry === null) return Promise.resolve({ ok: false, error: "no client entry" });
    cachedClient ??= bundleClient(clientEntry);
    return cachedClient;
  };
  if (clientEntry !== null) {
    const built = await buildClient();
    if (!built.ok) throw new Error(`client build failed:\n${built.error}`);
  }

  const providedKey = (serviceId: string): ServiceKey<unknown> => {
    const builtin = options.builtinKey?.(serviceId);
    const own = entry.contract?.id === serviceId ? entry.contract : undefined;
    if (builtin) {
      const wanted = builtin.contract?.version;
      if (own && wanted && !contractCompatible(wanted, own.version)) {
        throw new Error(
          `serves "${serviceId}" built against contract ${own.version.major}.${own.version.minor}, but this pane-ade provides ${wanted.major}.${wanted.minor}`,
        );
      }
      return builtin;
    }
    if (!own) {
      throw new Error(
        `provides "${serviceId}", which is not a built-in service; export \`contract\` from the shared entry`,
      );
    }
    return serviceKey<unknown>(serviceId, { contract: own });
  };
  const providedKeys = descriptor.provides.map(providedKey);

  let server: SupervisedPane | null = null;
  if (descriptor.server !== null) {
    server = supervisePane({
      id: descriptor.id,
      serverEntry: descriptor.server,
      dataDir: join(options.dataRoot ?? join(options.configDir, "data"), descriptor.id),
      cwd: dirname(descriptor.server),
      config: section,
      bridge: options.bridge,
      declared: {
        provides: descriptor.provides,
        requires: descriptor.requires,
      },
      ...(options.services ? { services: options.services } : {}),
      now: options.now,
      env: options.env,
      runner: options.runner,
    });
    try {
      await server.ready();
    } catch (error) {
      await server.dispose();
      throw error;
    }
  }

  const serverManifest = (): ServerManifest<Record<string, unknown>> => ({
    ...manifest,
    provides: providedKeys,
    requires: descriptor.requires.map((id) => serviceKey<unknown>(id)),
    ...(server && providedKeys.length > 0
      ? {
          services: (ctx) => {
            for (const key of providedKeys) {
              if (!key.contract) throw new Error(`service "${key.id}" has no contract`);
              ctx.provide(key, remoteService(key.contract, server.serviceEndpoint(key.id)));
            }
          },
        }
      : {}),
    publishers: () =>
      server
        ? [{ wire: (emit) => server.onPublish((method, params) => emit(method, params)) }]
        : [],
    onPaneClose: () => (server ? [(paneId: string) => server.paneClosed(paneId)] : []),
    dispose: () => server?.dispose(),
  });

  return {
    descriptor,
    manifest,
    server,
    hasClient: clientEntry !== null,
    clientCode: buildClient,
    invalidate: () => {
      cachedClient = null;
    },
    async reload() {
      cachedClient = null;
      const problems: string[] = [];
      try {
        methodSchemas = await importMethods(descriptor);
      } catch (error) {
        problems.push(`method schemas failed to reload: ${errorMessage(error)}`);
      }
      if (clientEntry !== null) {
        const built = await buildClient();
        if (!built.ok) problems.push(`client build failed:\n${built.error}`);
      }
      if (server) {
        try {
          await server.restart();
        } catch (error) {
          problems.push(`server failed to restart: ${errorMessage(error)}`);
        }
      }
      return problems;
    },
    reloadConfig() {
      try {
        section = readPaneConfig(descriptor.dir, entry.config);
      } catch (error) {
        return [errorMessage(error)];
      }
      server?.setConfig(section);
      return [];
    },
    restartNeeded: () => kernelInputs(descriptor) !== loadedInputs,
    serverManifest,
    methodSchemas: () => methodSchemas,
    undefinedIcons: () =>
      options.builtinIcons === undefined ? [] : undefinedIcons(descriptor, options.builtinIcons),
  };
}

function makeHost(loaded: Map<string, UserPane>): UserPaneHost {
  return {
    panes: () => [...loaded.values()],
    pane: (id) => loaded.get(id),
    async drop(id, reason) {
      const pane = loaded.get(id);
      if (!pane) return;
      loaded.delete(id);
      paneLog(id).error(`dropped: ${reason}`);
      await pane.server?.dispose();
    },
    async dispose() {
      const all = [...loaded.values()];
      loaded.clear();
      await Promise.all(all.map((pane) => pane.server?.dispose()));
    },
  };
}
