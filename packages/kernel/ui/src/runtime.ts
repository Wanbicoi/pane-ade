import type { CommandMeta } from "@pane-ade/core";
import type { Snapshot } from "@pane-ade/protocol";
import type {
  BarWidget,
  ClientContext,
  ClientManifest,
  CommandHandler,
  Opener,
  PaneHeaderHook,
  PaneStatusHook,
  Picker,
  PushParser,
  SearchProvider,
} from "@pane-ade/sdk/client";
import { setActiveClient } from "./active.ts";
import { createUiClient, type UiClient } from "./client.ts";
import { CORE_COMMANDS } from "./core-commands.ts";
import { reportError } from "./notifications.ts";
import { type Bindings, bindManifest, declare, type PaneUi } from "./registration.ts";
import { createSelectionRegistry, type SelectionRegistry } from "./selection-registry.ts";
import { selectionAction } from "./selection-request.ts";
import type { Pane as UiPane } from "./types.ts";
import { syncUserCommands } from "./user-commands.ts";

export type { PaneUi } from "./registration.ts";

export interface ClientRuntime {
  client: UiClient;
  manifests: readonly ClientManifest[];
  panes: Readonly<Record<string, PaneUi>>;
  paneList: readonly PaneUi[];
  commands: Readonly<Record<string, CommandHandler>>;
  commandMeta: readonly CommandMeta[];
  searchProviders: readonly SearchProvider[];
  paneStatusHooks: readonly PaneStatusHook[];
  paneHeaderHooks: readonly PaneHeaderHook[];
  /** The bar widgets of every pane package, keyed `<package id>.<key>`. */
  barWidgets: Readonly<Record<string, BarWidget>>;
  openers: readonly Opener[];
  picker: Picker | undefined;
  /** The selection readers of the mounted pane views. */
  selection: SelectionRegistry;
  paneTitle(pane: UiPane): string;
  notifySnapshot(snapshot: Snapshot): void;
  notifyPanesChanged(previous: readonly UiPane[], next: readonly UiPane[]): void;
  notifyPush(method: string, params: unknown): void;
  disposeAll(): void;
}

type SnapshotHandler = (snapshot: Snapshot) => void;
type PanesHandler = (panes: readonly UiPane[]) => void;
type PaneRemovedHandler = (paneId: string) => void;
type PushEntry = {
  method: string;
  parse: PushParser<unknown>;
  /** NOTE: Method syntax keeps the parameter bivariant, so a typed handler fits without a cast. */
  handler(params: unknown): void;
};
let current: ClientRuntime | null = null;

// @unit ui.get-runtime Resolve the installed client runtime, failing before it exists
export function getRuntime(): ClientRuntime {
  if (!current) throw new Error("client runtime is not initialized");
  return current;
}

// @unit ui.create-client-runtime Compose the client panes
// The client app's boot (`packages/apps/client/src/boot.ts`) calls this once. It declares
// every manifest first (registration.ts), then binds views, commands, search providers,
// hooks and widgets, so a clash fails before anything is bound.
export function createClientRuntime(
  manifests: readonly ClientManifest[],
  shellCommands: Readonly<Record<string, CommandHandler>> = {},
  shellCommandMeta: readonly CommandMeta[] = [],
  client: UiClient = createUiClient(),
): ClientRuntime {
  // @call ui.declare-panes Declare every manifest's pane types and command ids first
  const declared = declare(manifests, shellCommandMeta);
  const bindings: Bindings = {
    panes: {},
    commands: { ...CORE_COMMANDS, ...shellCommands },
    searchProviders: [],
    searchKindOwners: new Map(),
    paneStatusHooks: [],
    paneHeaderHooks: [],
    barWidgets: {},
  };
  for (const manifest of manifests) {
    // @call ui.bind-manifest Bind the manifest's views, handlers, providers, hooks and widgets
    bindManifest(manifest, declared, shellCommands, bindings);
    if (manifest.closeSuccessor) client.closeSuccessors.push(manifest.closeSuccessor);
  }
  const { panes, commands, searchProviders, paneStatusHooks, paneHeaderHooks, barWidgets } =
    bindings;
  const { commandMeta } = declared;
  const disposers: (() => void)[] = [];
  const snapshotHandlers: SnapshotHandler[] = [];
  const panesHandlers: PanesHandler[] = [];
  const removedHandlers: PaneRemovedHandler[] = [];
  const pushHandlers: PushEntry[] = [];
  const openers: Opener[] = [];
  let picker: Picker | undefined;

  // @call ui.create-selection-registry Keep the views' selection readers
  const selection = createSelectionRegistry();
  // A selection action bound to a key arrives without a selection; the toolbar collects it.
  for (const meta of commandMeta) {
    const handler = commands[meta.id];
    if (meta.selection !== undefined && handler !== undefined) {
      // @call ui.selection-action Collect the selection before the action runs
      commands[meta.id] = selectionAction(selection, meta.id, handler);
    }
  }

  const runtime: ClientRuntime = {
    client,
    manifests,
    panes,
    paneList: Object.values(panes),
    commands,
    commandMeta,
    searchProviders,
    paneStatusHooks,
    paneHeaderHooks,
    barWidgets,
    openers,
    selection,
    get picker() {
      return picker;
    },
    paneTitle(pane) {
      return pane.title ?? panes[pane.type]?.title(pane) ?? pane.type;
    },
    notifySnapshot(snapshot) {
      for (const handler of snapshotHandlers) handler(snapshot);
    },
    notifyPanesChanged(previous, next) {
      const nextIds = new Set(next.map((pane) => pane.id));
      const removed = previous.map((pane) => pane.id).filter((id) => !nextIds.has(id));
      for (const handler of removedHandlers) for (const paneId of removed) handler(paneId);
      for (const handler of panesHandlers) handler(next);
    },
    notifyPush(method, params) {
      for (const entry of pushHandlers) {
        if (entry.method !== method) continue;
        const result = entry.parse.safeParse(params);
        if (!result.success) continue;
        // NOTE: `PushClient` already warns once per method when a handler throws.
        entry.handler(result.data);
      }
    },
    disposeAll() {
      const errors: unknown[] = [];
      for (const manifest of manifests) {
        try {
          manifest.dispose?.();
        } catch (error) {
          errors.push(error);
        }
      }
      for (const disposer of disposers.splice(0).reverse()) {
        try {
          disposer();
        } catch (error) {
          errors.push(error);
        }
      }
      snapshotHandlers.length = 0;
      panesHandlers.length = 0;
      removedHandlers.length = 0;
      pushHandlers.length = 0;
      openers.length = 0;
      client.closeSuccessors.length = 0;
      picker = undefined;
      client.push.clear();
      client.socket.close();
      if (errors.length > 0) {
        throw new AggregateError(errors, "one or more client panes failed to dispose");
      }
    },
  };

  // NOTE: The user commands arrive with the config, after the runtime exists, and again on a reload.
  let userCommandIds: string[] = [];
  let userCommandsRaw: unknown;
  const syncUserCommandsFromStore = () => {
    const raw = client.store.getState().config?.sections.userCommands;
    if (raw === userCommandsRaw) return;
    userCommandsRaw = raw;
    // @call ui.sync-user-commands Register the config's user commands beside the panes' commands
    userCommandIds = syncUserCommands(commands, commandMeta, userCommandIds, raw);
  };
  disposers.push(client.store.subscribe(syncUserCommandsFromStore));
  syncUserCommandsFromStore();

  const context: ClientContext = {
    registerOpener(opener) {
      openers.unshift(opener);
    },
    registerPicker(next) {
      picker = next;
    },
    onSnapshot(handler) {
      snapshotHandlers.push(handler);
      return () => {
        const index = snapshotHandlers.indexOf(handler);
        if (index >= 0) snapshotHandlers.splice(index, 1);
      };
    },
    onPanesChanged(handler) {
      panesHandlers.push(handler);
      return () => {
        const index = panesHandlers.indexOf(handler);
        if (index >= 0) panesHandlers.splice(index, 1);
      };
    },
    onPaneRemoved(handler) {
      removedHandlers.push(handler);
      return () => {
        const index = removedHandlers.indexOf(handler);
        if (index >= 0) removedHandlers.splice(index, 1);
      };
    },
    onPush<T>(method: string, schema: PushParser<T>, handler: (params: T) => void) {
      const entry: PushEntry = {
        method,
        parse: schema,
        handler,
      };
      pushHandlers.push(entry);
      return () => {
        const index = pushHandlers.indexOf(entry);
        if (index >= 0) pushHandlers.splice(index, 1);
      };
    },
    onDispose(disposable) {
      disposers.push(disposable);
    },
  };

  current = runtime;
  setActiveClient(client);
  for (const manifest of manifests) {
    try {
      manifest.activate?.(context);
    } catch (error) {
      reportError(error, { severity: "warning", source: `pane.${manifest.id}` });
    }
  }
  return runtime;
}
