import type { ServiceConsumer, ServiceEndpoint } from "@pane-ade/sdk/server";
import { createEventPump } from "../event-pump.ts";
import {
  parseProtocolPayload,
  serviceCallParams,
  serviceParams,
  serviceSubscribeParams,
  serviceUnsubscribeParams,
} from "../protocol.ts";
import { PROVIDER_UNAVAILABLE, RpcError, type RpcPeer, UNDECLARED_SERVICE } from "../rpc.ts";
import type { ServiceGateway } from "./types.ts";

interface ConsumerSubscription {
  service: string;
  off: () => void;
  offResync: () => void;
}

interface ServiceGatewayOptions {
  id: string;
  callable: ReadonlySet<string>;
  /** Resolved lazily, like the bridge. Absent means no services are served. */
  services?: () => Promise<ServiceGateway>;
  getPeer: () => RpcPeer | null;
}

export interface ConsumerServiceGateway {
  handleRequest(method: string, params: unknown, signal: AbortSignal): Promise<unknown>;
  reset(): void;
}

// @unit loader.consumer-service-gateway Serve a child's calls and subscriptions to other panes' services
// One ordered buffer per child keeps events from different streams of
// one provider in the order they were emitted.
export function createServiceGateway(options: ServiceGatewayOptions): ConsumerServiceGateway {
  let subscriptions = new Map<number, ConsumerSubscription>();
  let pump: ReturnType<typeof createEventPump<{ subscription: number; payload: unknown }>> | null =
    null;
  let life: { consumer: ServiceConsumer; ended: Set<() => void> } | null = null;

  function consumer(): ServiceConsumer {
    if (!life) {
      const ended = new Set<() => void>();
      life = {
        ended,
        consumer: {
          id: options.id,
          onEnd: (handler) => {
            ended.add(handler);
            return () => void ended.delete(handler);
          },
        },
      };
    }
    return life.consumer;
  }

  async function endpoint(service: string): Promise<ServiceEndpoint> {
    if (!options.callable.has(service)) {
      throw new RpcError(`${options.id} did not declare service "${service}"`, UNDECLARED_SERVICE, {
        kind: "UndeclaredService",
        service,
      });
    }
    const gateway = options.services ? await options.services() : null;
    const resolved = gateway?.endpoint(service, consumer());
    if (!resolved) {
      throw new RpcError(`service "${service}" is not available`, PROVIDER_UNAVAILABLE, {
        kind: "ProviderUnavailable",
        service,
      });
    }
    return resolved;
  }

  function unsubscribe(params: unknown): null {
    const { subscription } = parseProtocolPayload(
      "kernel.service.unsubscribe",
      serviceUnsubscribeParams,
      params,
    );
    const held = subscriptions.get(subscription);
    held?.off();
    held?.offResync();
    subscriptions.delete(subscription);
    return null;
  }

  function subscribe(
    service: string,
    params: unknown,
    resolved: ServiceEndpoint,
  ): { subscription: number } {
    // NOTE: The child chose the id, so it knows it before the first event can arrive.
    const { event, subscription } = parseProtocolPayload(
      "kernel.service.subscribe",
      serviceSubscribeParams,
      params,
    );
    const current = options.getPeer();
    pump ??= createEventPump({
      deliver: (item) => current?.notify("pane.service.event", item),
      // NOTE: Overflow dropped events of unknown streams, so every service it follows resyncs.
      onResync: () => {
        for (const followed of new Set([...subscriptions.values()].map((held) => held.service))) {
          current?.notify("pane.service.resync", { service: followed });
        }
      },
    });
    const queue = pump;
    const off = resolved.subscribe(event, (payload) => queue.push({ subscription, payload }));
    // NOTE: The provider restarting is the same signal as this child falling behind.
    const offResync =
      resolved.onResync?.(() => current?.notify("pane.service.resync", { service })) ?? (() => {});
    subscriptions.set(subscription, { service, off, offResync });
    return { subscription };
  }

  return {
    async handleRequest(method, params, signal) {
      if (method === "kernel.service.unsubscribe") return unsubscribe(params);
      const { service } = parseProtocolPayload(method, serviceParams, params);
      const resolved = await endpoint(service);
      if (method === "kernel.service.call") {
        const { method: name, params: args } = parseProtocolPayload(
          method,
          serviceCallParams,
          params,
        );
        return resolved.call(name, args, signal);
      }
      if (method === "kernel.service.subscribe") return subscribe(service, params, resolved);
      throw new RpcError(`unknown kernel method ${method}`, -32601);
    },
    reset() {
      // NOTE: The services this spawn used let go of what they held for it, before its
      // subscriptions go: the process is gone, so nobody is left to read their output.
      const ending = life;
      life = null;
      for (const handler of ending?.ended ?? []) {
        try {
          handler();
        } catch {
          // NOTE: One service failing to let go must not keep the others holding on.
        }
      }
      for (const held of subscriptions.values()) {
        held.off();
        held.offResync();
      }
      subscriptions = new Map();
      pump?.dispose();
      pump = null;
    },
  };
}
