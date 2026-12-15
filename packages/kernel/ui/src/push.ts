import type { PushParser } from "@pane-ade/sdk/client";

type Handler<T> = (params: T) => void;
type AnyHandler = (method: string, params: unknown) => void;

interface Subscription {
  parse: PushParser<unknown>;
  /** NOTE: Method syntax keeps the parameter bivariant, so a typed handler fits without a cast. */
  handler(params: unknown): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// rules: TS-39 exception — `params` is validated by the schema the matching
// subscription carries, so only the envelope can be parsed here.
function parsePushFrame(raw: string): { method: string; params: unknown } | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  const { method, params } = value;
  if (typeof method !== "string" || method.length === 0) return null;
  return { method, params };
}

/*
 * NOTE: Each client runtime owns its own push table, so two runtimes never see each
 * other's handlers. The transport hands every frame to `receive`.
 */
export class PushClient {
  private readonly handlers = new Map<string, Set<Subscription>>();
  private readonly anyHandlers = new Set<AnyHandler>();
  private readonly warnedSchema = new Set<string>();
  private readonly warnedHandler = new Set<string>();
  private warnedMalformed = false;

  // @unit ui.push-on Subscribe to a push topic with its schema
  // The handler receives params validated against `schema`; a frame
  // that fails the schema is dropped for that subscription. The transport
  // stays generic — the schema travels with the subscription, mirroring
  // tRPC's `.input(schema)`.
  on<T>(method: string, schema: PushParser<T>, handler: Handler<T>): () => void {
    const set = this.handlers.get(method) ?? new Set();
    const subscription: Subscription = {
      parse: schema,
      handler,
    };
    set.add(subscription);
    this.handlers.set(method, set);
    return () => {
      set.delete(subscription);
      if (set.size === 0) this.handlers.delete(method);
    };
  }

  // @unit ui.push-on-any Subscribe to every push topic, unparsed
  // The client runtime uses this to hand pane-owned pushes to
  // `ClientContext.onPush` without the shell naming them.
  onAny(handler: AnyHandler): () => void {
    this.anyHandlers.add(handler);
    return () => {
      this.anyHandlers.delete(handler);
    };
  }

  // @unit ui.push-receive Handle one inbound push frame
  receive(raw: string): void {
    const message = parsePushFrame(raw);
    if (!message) {
      if (!this.warnedMalformed) {
        this.warnedMalformed = true;
        console.warn("[pane-ade] dropping a malformed push frame");
      }
      return;
    }
    for (const subscription of this.handlers.get(message.method) ?? []) {
      const result = subscription.parse.safeParse(message.params);
      if (!result.success) {
        this.warnSchema(message.method);
        continue;
      }
      try {
        subscription.handler(result.data);
      } catch (error) {
        this.warnHandler(message.method, error);
      }
    }
    for (const handler of this.anyHandlers) {
      try {
        handler(message.method, message.params);
      } catch (error) {
        this.warnHandler(message.method, error);
      }
    }
  }

  private warnSchema(method: string): void {
    if (this.warnedSchema.has(method)) return;
    this.warnedSchema.add(method);
    console.warn(`[pane-ade] dropping malformed "${method}" pushes`);
  }

  private warnHandler(method: string, error: unknown): void {
    if (this.warnedHandler.has(method)) return;
    this.warnedHandler.add(method);
    console.error(`[pane-ade] push "${method}" handler failed:`, error);
  }

  // @unit ui.push-reset Drop push state on reconnect
  // Subscriptions survive reconnects; the server re-pushes the
  // snapshot on open, so reset keeps the old call-site hook as a no-op.
  reset(_reason: string): void {}

  // @unit ui.push-clear Forget every push subscription
  clear(): void {
    this.handlers.clear();
    this.anyHandlers.clear();
  }
}

// @unit ui.create-push-client Create the client that dispatches server pushes to subscribers
export function createPushClient(): PushClient {
  return new PushClient();
}
