import type { ConfigService } from "@pane-ade/config";
import { errorMessage } from "@pane-ade/core";
import { createLogger } from "@pane-ade/core/logger";
import type { PaneAdeServices } from "./services.ts";
import { StateSync } from "./state-sync.ts";
import type { WsHub } from "./ws.ts";

const log = createLogger("server");

function logStateError(error: unknown): void {
  log.warn(`state projection failed: ${errorMessage(error)}`);
}

// @unit server.follow-workspace-config Hand the active workspace's root to the config service
// The active workspace is one for every client, so its config is the config in
// effect. Only a change of active workspace (or of its root or host) re-reads it.
function trackWorkspaceConfig(
  services: PaneAdeServices,
  configService: ConfigService,
): () => Promise<void> {
  // The workspace followed now, as `id host path`; "" is none, undefined is not known yet.
  let current: string | undefined;
  // @call server.one-at-a-time Apply workspace switches in order
  return oneAtATime(async () => {
    try {
      const active = await services.workspaces.getActive();
      const key = active ? `${active.id}\u0000${active.host}\u0000${active.path}` : "";
      if (key === current) return;
      current = key;
      if (!active) return await configService.setWorkspace(undefined);
      const [host, root] = await Promise.all([
        services.workspaces.host(active.id),
        services.workspaces.root(active.id),
      ]);
      await configService.setWorkspace({ host, root });
    } catch (error) {
      current = undefined;
      logWorkspaceConfigError(error);
    }
  });
}

function logWorkspaceConfigError(error: unknown): void {
  log.warn(`cannot read the workspace config: ${errorMessage(error)}`);
}

// @unit server.one-at-a-time Run each call after the previous one has settled
// So the last change is the one that sticks, whatever each call awaits.
function oneAtATime(run: () => Promise<void>): () => Promise<void> {
  let queue = Promise.resolve();
  return () => {
    queue = queue.then(run);
    return queue;
  };
}

interface LiveSyncOptions {
  hub: WsHub;
  services: PaneAdeServices;
  configService: ConfigService;
}

// @unit server.live-sync Wire live services into the push hub
// The single composition point for the live path. Pane publishers
// are wired first. State pushes go through `StateSync` so they cannot
// race.
export function startLiveSync({ hub, services, configService }: LiveSyncOptions): StateSync {
  const stateSync = new StateSync(services, configService, (method, params) =>
    hub.send(method, params),
  );
  hub.attachState(stateSync);

  for (const publisher of services.panePublishers) {
    // @call server.ws-send Send pane pushes
    publisher.wire((method, params) => hub.send(method, params));
  }

  // @call workspace.on-file-change Broadcast files that changed on disk
  services.fileWatcher.onChange((event) => hub.broadcast("file.changed", event));

  // @call layout.view-on-change Broadcast a pane's view state
  // @call server.sync-view Send it in order with the pane and layout pushes
  services.views.onChange((entry) => {
    void stateSync.syncView(entry).catch(logStateError);
  });

  // @call server.sync-surface Broadcast pane and tree updates of a surface
  services.surfaces.onChange((surfaceId) => {
    void stateSync.syncSurface(surfaceId).catch(logStateError);
  });

  // @call server.sync-snapshot Broadcast the workspace snapshot
  services.workspaces.onChange(() => {
    void stateSync.syncSnapshot().catch(logStateError);
  });

  // @call server.follow-workspace-config Layer the active workspace's config
  const followWorkspaceConfig = trackWorkspaceConfig(services, configService);
  services.workspaces.onChange(() => {
    void followWorkspaceConfig().catch(logWorkspaceConfigError);
  });
  void followWorkspaceConfig().catch(logWorkspaceConfigError);

  // @call config.on-change Broadcast config reloads
  configService.onConfigChange(() => stateSync.syncConfig());

  // @call config.on-custom-css-change Broadcast custom CSS presence
  configService.onCustomCssChange((present) => {
    hub.broadcast("config.customCssChanged", { present });
  });

  // @call config.start Start the config watchers
  configService.start();

  return stateSync;
}
