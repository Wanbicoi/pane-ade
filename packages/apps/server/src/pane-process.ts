import { join } from "node:path";
import { type ServiceGateway, supervisePane } from "@pane-ade/loader";
import { selfCommand } from "@pane-ade/loader/self-command";
import type { ServiceKey } from "@pane-ade/sdk";
import { type CommandRunner, remoteService, type ServerManifest } from "@pane-ade/sdk/server";
import type { WorkspaceService } from "@pane-ade/workspace";

interface PaneProcessOptions {
  manifest: ServerManifest<Record<string, unknown>>;
  dataRoot: string;
  workspaces: WorkspaceService;
  /** The system database file, for a pane that reads it. */
  systemDatabase: string;
  gateway: ServiceGateway;
  now: () => number;
  env: Readonly<Record<string, string | undefined>>;
  runner: CommandRunner;
  section(): unknown;
  onSectionChange(handler: () => void): () => void;
  ctx: {
    provide<T>(key: ServiceKey<T>, implementation: T): void;
    onDispose(handler: () => void | Promise<void>): void;
  };
}

interface LaunchedProcess {
  publish(ctx: PaneProcessOptions["ctx"]): Promise<void>;
  discard(): Promise<void>;
}

// @unit server.launch-pane-process Spawn a built-in pane's child process
// The same supervision a user pane gets: crash restarts with
// backoff, fail-fast calls while it is down, resync after a restart. Spawning
// is separate from publishing so every child starts at once and the services
// are then published in dependency order.
export function launchPaneProcess(options: Omit<PaneProcessOptions, "ctx">): LaunchedProcess {
  const { manifest } = options;
  const child = manifest.process?.child;
  if (!child) throw new Error(`${manifest.id} has no process child`);
  const provides = manifest.provides ?? [];
  const supervised = supervisePane({
    id: manifest.id,
    serverEntry: child,
    dataDir: join(options.dataRoot, manifest.id),
    cwd: process.cwd(),
    config: options.section(),
    bridge: async () => ({
      listWorkspaces: () => options.workspaces.list(),
      systemDatabasePath: async () => options.systemDatabase,
      resolveInWorkspace: async () => {
        throw new Error("built-in services resolve paths in the kernel, not through this bridge");
      },
    }),
    declared: {
      provides: provides.map((key) => key.id),
      requires: (manifest.requires ?? []).map((key) => key.id),
    },
    services: async () => options.gateway,
    now: options.now,
    env: manifest.process?.runsProgram
      ? { ...options.env, PANE_ADE_SELF: JSON.stringify(selfCommand()) }
      : options.env,
    runner: options.runner,
  });
  return {
    async publish(ctx) {
      ctx.onDispose(() => supervised.dispose());
      await supervised.ready();
      const stopWatching = options.onSectionChange(() => supervised.setConfig(options.section()));
      ctx.onDispose(stopWatching);
      for (const key of provides) {
        if (!key.contract) throw new Error(`service "${key.id}" has no contract`);
        ctx.provide(key, remoteService(key.contract, supervised.serviceEndpoint(key.id)));
      }
    },
    discard: () => supervised.dispose(),
  };
}
