import {
  createAppRouter,
  createComposition,
  loadPaneAdeConfig,
} from "@pane-ade/composition/server";
import { ConfigService } from "@pane-ade/config";
import { type PaneAdeConfig, PaneAdeError } from "@pane-ade/core";
import { createLogger } from "@pane-ade/core/logger";
import { callPaneMethod } from "@pane-ade/loader";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { accessResponse } from "./access.ts";
import { restoreColorScheme, saveColorScheme } from "./color-scheme-store.ts";
import { readDoctorFacts } from "./doctor-facts.ts";
import { embeddedClient } from "./embedded-client.ts";
import { startLiveSync } from "./live-sync.ts";
import { applyLogging } from "./logging.ts";
import { reportPanes } from "./pane-report.ts";
import type { PanePackageRuntime } from "./panes.ts";
import { createRestHandler } from "./rest.ts";
import { recordRunVersion } from "./run-version.ts";
import { isAllowedOrigin, isLoopbackHost } from "./security.ts";
import { bootstrap, createServices, type PaneAdeServices, shutdownServices } from "./services.ts";
import { createStaticHandler } from "./static.ts";
import { logTrpcError } from "./trpc-log.ts";
import { WsHub } from "./ws.ts";

const log = createLogger("server");

interface RunningServer {
  url: string;
  port: number;
  services: PaneAdeServices;
  hub: WsHub;
  stop: () => Promise<void>;
}

// @unit server.start-server Start the HTTP and WebSocket server
// Wires service events into the WS hub, mounts the tRPC control
// plane and the HTTP data plane, and serves the built UI bundle.
async function startServer(
  configService: ConfigService,
  services: PaneAdeServices,
  panes?: PanePackageRuntime,
): Promise<RunningServer> {
  const config = configService.current();
  const hub = new WsHub();

  // @call server.restore-color-scheme Restore the color mode the user last chose
  await restoreColorScheme(services.db, configService);

  // @call server.live-sync Wire live services into the push hub
  startLiveSync({ hub, services, configService });
  // @call server.record-run-version Remember this version and say which ran before an upgrade
  const upgradedFrom = await recordRunVersion(services.db);

  const app = services.application;
  const router = createAppRouter(
    {
      ...services,
      config,
      paneReport: () => reportPanes(panes),
      // @call server.read-doctor-facts Collect the doctor's facts from the running process
      doctorFacts: () => readDoctorFacts({ config, configService, upgradedFrom }),
      callUserPane: async (paneType, method, params) => {
        const owner = panes?.host.panes().find((pane) => pane.manifest.panes?.[paneType]);
        if (!owner) throw new PaneAdeError(`no user pane owns the pane type "${paneType}"`);
        return callPaneMethod(owner, method, params);
      },
      reloadUserPane: async (id) => {
        if (!panes) throw new PaneAdeError("this server runs without user panes");
        // @call server.reload-user-pane Reload the user pane now
        return panes.reload(id, (method, params) => hub.send(method, params));
      },
      safeMode: panes?.safeMode ?? false,
      upgradedFrom,
      // @call server.save-color-scheme Store the mode the user chose
      setColorScheme: (mode) => saveColorScheme(services.db, configService, mode),
      broadcast: (method, params) => hub.send(method, params),
      app,
    },
    services.composition.server,
  );
  // @call server.rest-routes Route HTTP data-plane requests
  const rest = createRestHandler(config, services);
  // @call server.static-handler Create static handler
  const serveStatic = createStaticHandler(embeddedClient.files);

  const server = Bun.serve({
    port: config.port,
    hostname: config.host,
    // Bun closes a request that sends no bytes for 10s by default; a slow call (an agent, a
    // service starting up) must not be cut. 255s is Bun's maximum.
    idleTimeout: 255,
    websocket: {
      open: (ws) => void hub.open(ws),
      close: (ws) => hub.close(ws),
    },
    fetch(request, server) {
      const url = new URL(request.url);
      const denied = accessResponse(
        request,
        url,
        server.requestIP(request)?.address ?? "",
        config.accessToken,
      );
      if (denied) return denied;
      if (url.pathname === "/ws") {
        if (!isAllowedOrigin(request, config)) {
          log.warn(
            `rejected websocket upgrade from origin ${request.headers.get("origin") ?? "none"}`,
          );
          return new Response("forbidden origin", { status: 403 });
        }
        const upgraded = server.upgrade(request);
        return upgraded ? undefined : new Response("websocket upgrade failed", { status: 400 });
      }
      if (url.pathname === "/trpc" || url.pathname.startsWith("/trpc/")) {
        if (request.method !== "GET" && !isAllowedOrigin(request, config)) {
          log.warn(`rejected ${request.method} from origin ${request.headers.get("origin")}`);
          return new Response("forbidden origin", { status: 403 });
        }
        return fetchRequestHandler({
          endpoint: "/trpc",
          req: request,
          router,
          createContext: () => ({}),
          onError: ({ error, path, type }) => logTrpcError(error, { path, type }),
        });
      }
      if (url.pathname.startsWith("/api/")) {
        if (request.method !== "GET" && !isAllowedOrigin(request, config)) {
          log.warn(`rejected ${request.method} from origin ${request.headers.get("origin")}`);
          return new Response("forbidden origin", { status: 403 });
        }
        const segments = url.pathname.slice("/api/".length).split("/").filter(Boolean);
        return rest(request, segments);
      }
      return serveStatic(url.pathname, request.headers.get("accept-encoding") ?? undefined);
    },
  });

  const port = server.port ?? config.port;
  log.info(`listening on http://${config.host}:${port} (database ${config.database})`);
  if (!isLoopbackHost(config.host) && config.accessToken === "") {
    log.warn(
      `listening beyond this machine (${config.host}) with no accessToken: anyone who can reach port ${port} can use the terminals`,
    );
  }

  return {
    url: `http://${config.host}:${port}`,
    port,
    services,
    hub,
    stop: async () => {
      configService.dispose();
      for (const ws of hub.clients) ws.close();
      server.stop(true);
      await shutdownServices(services);
    },
  };
}

// @unit server.run Compose services and start serving
// Opens the database, runs migrations, creates every pane
// service, bootstraps first-run state, and starts serving.
export async function run(
  config: PaneAdeConfig,
  opts: { cwd?: string; panes?: PanePackageRuntime } = {},
): Promise<RunningServer> {
  const composition = opts.panes?.composition ?? createComposition();
  // @call config.snapshot Build the initial config push
  const configService = new ConfigService({
    initial: config,
    reload: { load: (options) => loadPaneAdeConfig(options, composition) },
  });
  // NOTE: A run with pane packages is a real one; it keeps its log where the loader keeps its own.
  // @call server.apply-logging Set the log levels and the log file size
  const stopLogging = opts.panes ? applyLogging(configService) : undefined;
  // @call server.create-services Create services
  const services = await createServices(configService, opts.panes);
  // @call server.bootstrap Bootstrap first run
  await bootstrap(services, opts.cwd ?? process.cwd());
  // @call server.start-server Start server
  const server = await startServer(configService, services, opts.panes);
  const stop = server.stop;
  server.stop = async () => {
    await stop();
    stopLogging?.();
  };
  return server;
}

export { embeddedClient } from "./embedded-client.ts";
export { loadPanes } from "./panes.ts";
