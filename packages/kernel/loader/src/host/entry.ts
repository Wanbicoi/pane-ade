/*
 * The child-process side of a pane. The program runs it as its `child` command
 * (`self-command.ts`), with the arguments after it:
 *
 *   <self> child <server-entry> <pane-id> <data-dir>
 *
 * The server entry is a built-in child's id (`childProcesses`) or a user pane's file.
 *
 * stdout carries JSON-RPC to the kernel, so `console.log` is redirected to
 * stderr before any user code runs; a stray log line can never corrupt the
 * protocol. The pane's default export is a `ServerPaneDefinition`.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { errorMessage } from "@pane-ade/core";
import { workspaceSchema } from "@pane-ade/core/schema";
import { migrate, openPaneDatabase, openReadonlyDatabase } from "@pane-ade/db";
import type { ServiceKey } from "@pane-ade/sdk";
import {
  localEndpoint,
  type PaneHostContext,
  remoteService,
  type ServerMigration,
  type ServerPaneDefinition,
  type ServiceEndpoint,
} from "@pane-ade/sdk/server";
import { z } from "zod";
import { expectedFailureOut } from "../expected-failure.ts";
import { importPaneFile } from "../import-pane-file.ts";
import {
  paneCallParams,
  paneClosedParams,
  paneConfigParams,
  paneHttpParams,
  parseProtocolPayload,
  serviceCallParams,
  serviceEventParams,
  serviceResyncParams,
  serviceSubscribeParams,
  serviceUnsubscribeParams,
} from "../protocol.ts";
import { createRpcPeer, PROVIDER_UNAVAILABLE, pumpLines, RpcError } from "../rpc.ts";
import { childProcesses } from "../self-command.ts";

const SUBSCRIBE_RETRIES = 100;
const SUBSCRIBE_RETRY_MS = 100;

const [entry, id, dataDir] = process.argv.slice(3);
if (!entry || !id || !dataDir) {
  console.error("usage: entry.ts <server-entry> <pane-id> <data-dir>");
  process.exit(2);
}

const writeProtocol = (line: string): void => {
  process.stdout.write(`${line}\n`);
};
console.log = (...args: unknown[]) => console.error(...args);
console.info = (...args: unknown[]) => console.error(...args);

const paneCloseHandlers: ((paneId: string) => void | Promise<void>)[] = [];
let definition: ServerPaneDefinition | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * NOTE: A loaded module default is usable when it is an object: its methods and hooks
 * are functions, which a schema cannot check. The call sites type them.
 */
function isServerPaneDefinition(value: unknown): value is ServerPaneDefinition {
  return isRecord(value);
}

const provided = new Map<string, ServiceEndpoint>();
const servedSubscriptions = new Map<number, () => void>();
const consumedSubscriptions = new Map<number, (payload: unknown) => void>();
let nextConsumedSubscription = 1;
const resyncHandlers: ((serviceId: string) => void)[] = [];
let currentConfig: unknown;
const configHandlers: ((config: unknown) => void)[] = [];

const peer = createRpcPeer({
  write: writeProtocol,
  onRequest: async (method, params, signal) => {
    if (method === "pane.service.call") {
      const {
        service,
        method: name,
        params: args,
      } = parseProtocolPayload(method, serviceCallParams, params);
      const endpoint = provided.get(service);
      if (!endpoint) throw new RpcError(`${id} does not provide "${service}"`, -32601);
      return endpoint.call(name, args, signal);
    }
    if (method === "pane.service.subscribe") {
      const { service, event, subscription } = parseProtocolPayload(
        method,
        serviceSubscribeParams,
        params,
      );
      const endpoint = provided.get(service);
      if (!endpoint) throw new RpcError(`${id} does not provide "${service}"`, -32601);
      const off = endpoint.subscribe(event, (payload) =>
        peer.notify("pane.service.event", { subscription, payload }),
      );
      servedSubscriptions.set(subscription, off);
      return { subscription };
    }
    if (method === "pane.service.unsubscribe") {
      const { subscription } = parseProtocolPayload(method, serviceUnsubscribeParams, params);
      servedSubscriptions.get(subscription)?.();
      servedSubscriptions.delete(subscription);
      return null;
    }
    if (method === "pane.shutdown") {
      await definition?.dispose?.();
      setTimeout(() => process.exit(0), 0);
      return null;
    }
    if (definition === null) throw new RpcError("pane is not ready");
    if (method === "pane.call") {
      const { method: name, params: input } = parseProtocolPayload(method, paneCallParams, params);
      const handler = definition.methods?.[name];
      if (!handler) throw new RpcError(`${id} has no method "${name}"`, -32601);
      try {
        return await handler(input, context);
      } catch (error) {
        throw expectedFailureOut(error) ?? error;
      }
    }
    if (method === "pane.http") {
      if (!definition.http) throw new RpcError(`${id} serves no HTTP`, -32601);
      const { request } = parseProtocolPayload(method, paneHttpParams, params);
      return definition.http(request, context);
    }
    throw new RpcError(`unknown method ${method}`, -32601);
  },
  onPushError: (method, error) =>
    context.log("error", `push ${method} failed: ${errorMessage(error)}`),
  onPush: (method, params) => {
    if (method === "pane.service.event") {
      const { subscription, payload } = parseProtocolPayload(method, serviceEventParams, params);
      consumedSubscriptions.get(subscription)?.(payload);
      return;
    }
    if (method === "pane.config") {
      currentConfig = parseProtocolPayload(method, paneConfigParams, params).section;
      for (const handler of configHandlers) handler(currentConfig);
      return;
    }
    if (method === "pane.service.resync") {
      const { service } = parseProtocolPayload(method, serviceResyncParams, params);
      for (const handler of resyncHandlers) handler(service);
      return;
    }
    if (method !== "pane.closed") return;
    const { paneId } = parseProtocolPayload(method, paneClosedParams, params);
    for (const handler of paneCloseHandlers) {
      Promise.resolve(handler(paneId)).catch((error: unknown) => {
        context.log("error", `onPaneClose failed: ${errorMessage(error)}`);
      });
    }
  },
});

function kernelEndpoint(serviceId: string): ServiceEndpoint {
  return {
    call: (method, params, signal) =>
      peer.call(
        "kernel.service.call",
        { service: serviceId, method, params },
        signal ? { signal } : {},
      ),
    subscribe(event, handler) {
      // NOTE: Chosen and registered before asking: an event can arrive in the same read as the reply.
      const subscription = nextConsumedSubscription++;
      consumedSubscriptions.set(subscription, handler);
      let closed = false;
      // NOTE: A provider that is not published yet answers "unavailable"; keep asking,
      // so a pane may subscribe at startup regardless of start order.
      const attempt = (tries: number): void => {
        peer
          .call("kernel.service.subscribe", { service: serviceId, event, subscription })
          .then(() => {
            if (closed) void peer.call("kernel.service.unsubscribe", { subscription });
          })
          .catch((error: unknown) => {
            const retryable = error instanceof RpcError && error.code === PROVIDER_UNAVAILABLE;
            if (retryable && !closed && tries < SUBSCRIBE_RETRIES) {
              setTimeout(() => attempt(tries + 1), SUBSCRIBE_RETRY_MS);
              return;
            }
            consumedSubscriptions.delete(subscription);
            peer.notify("pane.log", {
              level: "warn",
              message: `subscribe to ${serviceId}.${event} failed: ${errorMessage(error)}`,
            });
          });
      };
      attempt(0);
      return () => {
        closed = true;
        consumedSubscriptions.delete(subscription);
        void peer.call("kernel.service.unsubscribe", { subscription }).catch(() => {});
      };
    },
  };
}

const context: PaneHostContext = {
  id,
  dataDir,
  // @unit loader.open-pane-database Give a pane its own database with its migrations applied
  openDatabase: async <Schema>(migrations: Readonly<Record<string, ServerMigration>>) => {
    // @call db.open-pane-database Open the pane's file
    const db = openPaneDatabase<Schema>(join(dataDir, "pane.db"));
    // @call db.migrate Run the pane's pending migrations
    await migrate(db, migrations);
    return db;
  },
  // @unit loader.open-system-database Give a pane a read-only view of the system database
  openSystemDatabase: async <Schema>() =>
    // @call db.open-readonly-database Open the system file for reading
    openReadonlyDatabase<Schema>(
      parseProtocolPayload(
        "kernel.database.system",
        z.string(),
        await peer.call("kernel.database.system"),
      ),
    ),
  workspaces: {
    list: async () =>
      parseProtocolPayload(
        "kernel.workspaces.list",
        z.array(workspaceSchema),
        await peer.call("kernel.workspaces.list"),
      ),
    resolve: async (workspaceId, path) =>
      parseProtocolPayload(
        "kernel.workspaces.resolve",
        z.string(),
        await peer.call("kernel.workspaces.resolve", { workspaceId, path }),
      ),
  },
  publish: (method, params) => peer.notify("pane.publish", { method, params }),
  log: (level, message, fields) =>
    peer.notify("pane.log", { level, message, ...(fields ? { fields } : {}) }),
  onPaneClose: (handler) => {
    paneCloseHandlers.push(handler);
  },
  services: {
    get<T>(key: ServiceKey<T>): T {
      if (!key.contract)
        throw new Error(`service "${key.id}" has no contract, so it cannot be called`);
      return remoteService<T>(key.contract, kernelEndpoint(key.id));
    },
  },
  onServiceResync: (handler) => {
    resyncHandlers.push(handler);
  },
  // rules: TS-04 exception — the host hands a pane its own config section
  // as untyped JSON; remove when a pane declares a schema for its section.
  config: <T>() => currentConfig as T | undefined,
  onConfig: (handler) => {
    configHandlers.push(handler);
  },
};

process.on("uncaughtException", (error) => {
  peer.notify("pane.log", {
    level: "error",
    message: `uncaught: ${error.stack ?? error.message}`,
  });
  setTimeout(() => process.exit(1), 50);
});
process.on("unhandledRejection", (reason) => {
  const message = reason instanceof Error ? (reason.stack ?? reason.message) : String(reason);
  peer.notify("pane.log", { level: "error", message: `unhandled rejection: ${message}` });
  setTimeout(() => process.exit(1), 50);
});

void pumpLines(Bun.stdin.stream(), (line) => peer.receive(line), {
  onOversize: (bytes) => console.error(`request of ${bytes} bytes dropped: over the protocol cap`),
})
  .catch((error: unknown) => {
    console.error("stdin pump failed", error);
    process.exit(1);
  })
  .then(() => process.exit(0));

try {
  mkdirSync(dataDir, { recursive: true });
  const builtin = childProcesses.get(entry);
  const loaded: unknown = builtin ? await builtin() : await importPaneFile(entry);
  const candidate = isRecord(loaded) ? loaded.default : undefined;
  if (!isServerPaneDefinition(candidate)) {
    throw new Error("the server entry must export a defineServerPane(...) result as default");
  }
  definition = candidate;
  for (const { key, implementation } of (await definition.services?.(context)) ?? []) {
    if (!key.contract) {
      throw new Error(`service "${key.id}" has no contract, so it cannot be served`);
    }
    provided.set(key.id, localEndpoint(key.contract, implementation));
  }
  await definition.activate?.(context);
  peer.notify("pane.ready", {
    methods: Object.keys(definition.methods ?? {}),
    provides: [...provided.keys()],
  });
} catch (error) {
  const detail = error instanceof Error ? (error.stack ?? error.message) : errorMessage(error);
  peer.notify("pane.failed", { message: detail });
  setTimeout(() => process.exit(1), 50);
}
