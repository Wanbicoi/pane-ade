import type { CommandMeta, PaneDefinition, PaneTraits } from "@pane-ade/core";
import { contractProblem } from "@pane-ade/sdk";
import type {
  BarWidget,
  ClientManifest,
  CommandHandler,
  PaneHeaderHook,
  PaneStatusHook,
  PaneView,
  SearchProvider,
} from "@pane-ade/sdk/client";

export interface PaneUi extends PaneView {
  type: string;
  floatSize?: { readonly w: number; readonly h: number };
  defaultFloating?: boolean;
  singleton?: boolean;
  traits?: PaneTraits;
}

/*
 * @summary What the manifests declare: pane types and command ids, each with its owner
 * @details Built first, over every manifest, so a view or a handler binds against the whole
 * | set and not just the manifests loaded before it.
 */
interface Declarations {
  readonly definitions: ReadonlyMap<string, PaneDefinition>;
  /** Pane type to the package id that declares it. */
  readonly paneOwners: ReadonlyMap<string, string>;
  /** Command id to the package id that declares it. */
  readonly commandOwners: ReadonlyMap<string, string>;
  /** Shell commands first, then each declared command once. */
  readonly commandMeta: CommandMeta[];
  readonly commandIds: ReadonlySet<string>;
}

/*
 * @summary The live pieces the bindings fill, in the order the runtime reads them
 */
export interface Bindings {
  readonly panes: Record<string, PaneUi>;
  readonly commands: Record<string, CommandHandler>;
  readonly searchProviders: SearchProvider[];
  readonly searchKindOwners: Map<string, string>;
  readonly paneStatusHooks: PaneStatusHook[];
  readonly paneHeaderHooks: PaneHeaderHook[];
  readonly barWidgets: Record<string, BarWidget>;
}

// @unit ui.declare-panes Declare every manifest's pane types and command ids, rejecting clashes
// Runs before any binding, so a view or handler can see every owner. The contract check
// stays here because a manifest on another contract must not declare anything.
export function declare(
  manifests: readonly ClientManifest[],
  shellCommandMeta: readonly CommandMeta[],
): Declarations {
  const ids = new Set<string>();
  const definitions = new Map<string, PaneDefinition>();
  const paneOwners = new Map<string, string>();
  const commandOwners = new Map<string, string>();
  const commandMeta: CommandMeta[] = [...shellCommandMeta];
  const commandIds = new Set(shellCommandMeta.map((command) => command.id));

  for (const manifest of manifests) {
    if (ids.has(manifest.id)) throw new Error(`duplicate pane id: ${manifest.id}`);
    ids.add(manifest.id);
    const refused = contractProblem(manifest.contract);
    if (refused !== null) throw new Error(`pane "${manifest.id}" ${refused}`);
    // @call ui.declare-pane-types Record the manifest's pane types
    declarePaneTypes(manifest, definitions, paneOwners);
    // @call ui.declare-commands Record the manifest's command ids
    declareCommands(manifest, commandOwners, commandIds, commandMeta);
  }
  return { definitions, paneOwners, commandOwners, commandMeta, commandIds };
}

// @unit ui.declare-pane-types Record a manifest's pane definitions, one owner per type
function declarePaneTypes(
  manifest: ClientManifest,
  definitions: Map<string, PaneDefinition>,
  paneOwners: Map<string, string>,
): void {
  for (const definition of Object.values(manifest.panes ?? {})) {
    if (definitions.has(definition.type)) {
      throw new Error(`duplicate pane definition: ${definition.type}`);
    }
    definitions.set(definition.type, definition);
    paneOwners.set(definition.type, manifest.id);
  }
}

// @unit ui.declare-commands Record a manifest's commands, one owner per command id
function declareCommands(
  manifest: ClientManifest,
  commandOwners: Map<string, string>,
  commandIds: Set<string>,
  commandMeta: CommandMeta[],
): void {
  for (const command of manifest.commands ?? []) {
    const owner = commandOwners.get(command.id);
    if (owner !== undefined) {
      throw new Error(
        `command "${command.id}" is declared by both "${owner}" and "${manifest.id}"`,
      );
    }
    commandOwners.set(command.id, manifest.id);
    if (commandIds.has(command.id)) continue;
    commandIds.add(command.id);
    commandMeta.push(command);
  }
}

// @unit ui.bind-manifest Bind one manifest's views, handlers, providers, hooks and widgets
export function bindManifest(
  manifest: ClientManifest,
  declared: Declarations,
  shellCommands: Readonly<Record<string, CommandHandler>>,
  bindings: Bindings,
): void {
  // @call ui.bind-views Bind the pane views the manifest owns
  bindViews(manifest, declared, bindings.panes);
  // @call ui.bind-command-handlers Bind the command handlers the manifest provides
  bindCommandHandlers(manifest, declared, shellCommands, bindings.commands);
  // @call ui.bind-search-providers Register the search providers, one per kind
  bindSearchProviders(manifest, bindings.searchProviders, bindings.searchKindOwners);
  // @call ui.bind-hooks Collect the status and header hooks
  bindHooks(manifest, bindings);
  // @call ui.bind-bar-widgets Key the bar widgets by package id
  bindBarWidgets(manifest, bindings.barWidgets);
}

// @unit ui.bind-views Bind a manifest's views to the pane types it owns
function bindViews(
  manifest: ClientManifest,
  declared: Declarations,
  panes: Record<string, PaneUi>,
): void {
  const panePackageId = manifest.id;
  for (const [type, view] of Object.entries(manifest.views ?? {})) {
    const owner = declared.paneOwners.get(type);
    if (owner === undefined) {
      throw new Error(`pane "${panePackageId}" has a view for unknown pane type "${type}"`);
    }
    if (owner !== panePackageId) {
      throw new Error(
        `pane "${panePackageId}" has a view for pane type "${type}" owned by "${owner}"`,
      );
    }
    if (panes[type]) throw new Error(`duplicate pane view: ${type}`);
    const definition = declared.definitions.get(type);
    if (!definition)
      throw new Error(`pane "${panePackageId}" has a view for unknown pane type "${type}"`);
    panes[type] = {
      type,
      ...view,
      floatSize: definition.floatSize,
      defaultFloating: definition.defaultFloating,
      singleton: definition.singleton,
      traits: definition.traits,
    };
  }
}

// @unit ui.bind-command-handlers Bind a manifest's command handlers to the commands they name
function bindCommandHandlers(
  manifest: ClientManifest,
  declared: Declarations,
  shellCommands: Readonly<Record<string, CommandHandler>>,
  commands: Record<string, CommandHandler>,
): void {
  const panePackageId = manifest.id;
  for (const [id, handler] of Object.entries(manifest.commandHandlers ?? {})) {
    const owner = declared.commandOwners.get(id);
    if (owner !== undefined && owner !== panePackageId) {
      throw new Error(`pane "${panePackageId}" handles command "${id}" owned by "${owner}"`);
    }
    if (owner === undefined && !declared.commandIds.has(id) && !Object.hasOwn(shellCommands, id)) {
      throw new Error(`pane "${panePackageId}" handles unknown command "${id}"`);
    }
    commands[id] = handler;
  }
}

// @unit ui.bind-search-providers Register each search provider under its kind, one owner per kind
// NOTE: `workbench.pick` and a scoped search find a provider by kind, so a second
// provider of one kind would silently answer the first one's requests.
function bindSearchProviders(
  manifest: ClientManifest,
  searchProviders: SearchProvider[],
  searchKindOwners: Map<string, string>,
): void {
  const panePackageId = manifest.id;
  for (const provider of manifest.searchProviders ?? []) {
    const owner = searchKindOwners.get(provider.kind);
    if (owner !== undefined) {
      throw new Error(
        `search kind "${provider.kind}" is provided by both "${owner}" and "${panePackageId}"`,
      );
    }
    searchKindOwners.set(provider.kind, panePackageId);
    searchProviders.push(provider);
  }
}

// @unit ui.bind-hooks Collect a manifest's pane status and pane header hooks
function bindHooks(manifest: ClientManifest, bindings: Bindings): void {
  bindings.paneStatusHooks.push(...Object.values(manifest.paneStatus ?? {}));
  bindings.paneHeaderHooks.push(...Object.values(manifest.paneHeader ?? {}));
}

// @unit ui.bind-bar-widgets Key a manifest's bar widgets as `<package id>.<key>`
function bindBarWidgets(manifest: ClientManifest, barWidgets: Record<string, BarWidget>): void {
  for (const [key, widget] of Object.entries(manifest.barWidgets ?? {})) {
    barWidgets[`${manifest.id}.${key}`] = widget;
  }
}
