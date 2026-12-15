import {
  createHostServer,
  type Host,
  type HostEvent,
  type HostLookup,
  type HostReply,
  type HostServer,
} from "@pane-ade/core";
import type { KernelService } from "@pane-ade/sdk";
import type { ServiceConsumer } from "@pane-ade/sdk/server";
import type { PaneAdeServices } from "./services.ts";

type HostCalls = Pick<KernelService, "hostCall" | "onHostEvent">;

const failure = (message: string): HostReply => ({ ok: false, message });

// @unit server.consumer-host-calls Run a pane process's host operations, owning what it starts
// The processes a pane process starts on a host belong to it: they send their output
// only to it, and when its process ends, by a crash or a stop, they are stopped, as a
// local child's are with its parent.
/** @public Tested directly; `createKernelService` is the caller. */
export function createConsumerHostCalls(
  hosts: Pick<HostLookup, "get">,
  consumer: ServiceConsumer,
): HostCalls {
  const listeners = new Set<(event: HostEvent) => void>();
  /** NOTE: This caller's side of each host it has used. A host that reconnects is a new object, so it gets a clean one. */
  const servers = new Map<Host, HostServer>();

  const serverOf = (host: Host): HostServer => {
    let server = servers.get(host);
    if (!server) {
      server = createHostServer(host, (event) => {
        for (const listener of listeners) listener(event);
      });
      servers.set(host, server);
    }
    return server;
  };

  consumer.onEnd(() => {
    for (const server of servers.values()) server.dispose();
    servers.clear();
    listeners.clear();
  });

  return {
    // @call core.create-host-server Run the operation on the host, which owns the processes it starts
    hostCall: async (hostId, call) => {
      try {
        const host = await hosts.get(hostId);
        if (!host) return failure(`host is not available: ${hostId}`);
        return await serverOf(host).call(call);
      } catch (error) {
        // A host that cannot be reached is an answer, with the reason, like any other failure.
        return failure(error instanceof Error ? error.message : String(error));
      }
    },
    onHostEvent: (handler) => {
      listeners.add(handler);
      return () => listeners.delete(handler);
    },
  };
}

// @unit server.kernel-service Publish the kernel's workspace and pane operations as a service
// The application layer is built with the services and reached from
// them, so the provider never looks one up from process-wide state. Path
// resolution is the workspace service's guard, so a caller gets the same
// containment the in-process panes use. Each calling pane process gets its own
// instance, so what it started on a host is told apart from what another did.
export function createKernelService(
  services: () => PaneAdeServices,
): (consumer: ServiceConsumer) => KernelService {
  const app = () => services().application;
  return (consumer) => ({
    listWorkspaces: () => services().workspaces.list(),
    getWorkspace: (workspaceId) => services().workspaces.get(workspaceId),
    // @call workspace.path-resolve Resolve the path from the workspace root
    resolveInWorkspace: (workspaceId, path) => services().workspaces.resolve(workspaceId, path),
    // @call server.consumer-host-calls Run host operations for this caller
    ...createConsumerHostCalls({ get: (hostId) => services().hosts.get(hostId) }, consumer),
    createWorkspace: (path, host) => app().addWorkspace(path, host),
    removeWorkspace: (workspaceId) => app().removeWorkspace(workspaceId),
    activateWorkspace: (workspaceId) => app().activateWorkspace(workspaceId),
    startPane: (paneId, options, context) => app().startPane(paneId, options ?? {}, context),
    restartPane: (paneId, context) => app().restartPane(paneId, context),
  });
}
