import { errorMessage } from "@pane-ade/core";
import { paneLog } from "../pane-log.ts";
import type { RpcPeer } from "../rpc.ts";

interface ProviderSubscription {
  service: string;
  event: string;
  handler: (payload: unknown) => void;
  remoteId: number | null;
  closed: boolean;
}

interface ProviderSubscriptionsOptions {
  id: string;
  getPeer: () => RpcPeer | null;
}

// @unit loader.provider-subscriptions Hold kernel subscriptions on the services a child serves
// Subscriptions survive a child restart: their ids are re-registered
// after it reports ready, so a consumer never has to resubscribe.
export class ProviderSubscriptions {
  private readonly subscriptions = new Set<ProviderSubscription>();
  private readonly byRemoteId = new Map<number, ProviderSubscription>();
  private nextRemoteId = 1;

  constructor(private readonly options: ProviderSubscriptionsOptions) {}

  add(service: string, event: string, handler: (payload: unknown) => void): ProviderSubscription {
    const subscription: ProviderSubscription = {
      service,
      event,
      handler,
      remoteId: null,
      closed: false,
    };
    this.subscriptions.add(subscription);
    return subscription;
  }

  attach(subscription: ProviderSubscription): void {
    const current = this.options.getPeer();
    if (!current || subscription.closed) return;
    // NOTE: Register the id before asking: an event can arrive in the same read as the reply.
    const remoteId = this.nextRemoteId++;
    subscription.remoteId = remoteId;
    this.byRemoteId.set(remoteId, subscription);
    void current
      .call("pane.service.subscribe", {
        service: subscription.service,
        event: subscription.event,
        subscription: remoteId,
      })
      .catch((error: unknown) => {
        this.byRemoteId.delete(remoteId);
        if (subscription.remoteId === remoteId) subscription.remoteId = null;
        paneLog(this.options.id).warn(`resubscribe failed: ${errorMessage(error)}`);
      });
  }

  attachAll(): void {
    for (const subscription of this.subscriptions) this.attach(subscription);
  }

  handleEvent(remoteId: number, payload: unknown): void {
    this.byRemoteId.get(remoteId)?.handler(payload);
  }

  /** Forget the child's ids; the subscriptions themselves stay for the next spawn. */
  clearRemote(): void {
    this.byRemoteId.clear();
    for (const subscription of this.subscriptions) subscription.remoteId = null;
  }

  remove(subscription: ProviderSubscription): void {
    subscription.closed = true;
    this.subscriptions.delete(subscription);
    if (subscription.remoteId !== null) {
      this.byRemoteId.delete(subscription.remoteId);
      void this.options
        .getPeer()
        ?.call("pane.service.unsubscribe", { subscription: subscription.remoteId })
        .catch(() => {});
    }
  }
}
