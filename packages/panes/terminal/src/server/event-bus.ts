type Handler<T> = (payload: T) => void;

/**
 * NOTE: A handler erased for storage. Method syntax keeps the parameter bivariant, so
 * a handler typed for one event fits without a cast; each handler is only ever
 * called with the payload of the event it was registered for.
 */
interface StoredHandler {
  handle(payload: unknown): void;
}

function findStored<T>(
  handlers: ReadonlySet<StoredHandler>,
  handler: Handler<T>,
): StoredHandler | undefined {
  for (const stored of handlers) {
    if (stored.handle === handler) return stored;
  }
  return undefined;
}

// TODO: what is this? why? in which app feature behavior?
export class EventBus<TEvents extends object> {
  private handlers = new Map<keyof TEvents, Set<StoredHandler>>();

  // @unit terminal.event-bus-on Subscribe a handler to an event and return its unsubscribe
  on<K extends keyof TEvents>(event: K, handler: Handler<TEvents[K]>): () => void {
    const set = this.handlers.get(event) ?? new Set();
    if (!findStored(set, handler)) set.add({ handle: handler });
    this.handlers.set(event, set);
    // @call terminal.event-bus-off Unsubscribe through the returned function
    return () => this.off(event, handler);
  }

  // @unit terminal.event-bus-off Remove a handler and drop the event once it has none
  off<K extends keyof TEvents>(event: K, handler: Handler<TEvents[K]>): void {
    const set = this.handlers.get(event);
    if (!set) return;
    const stored = findStored(set, handler);
    if (stored) set.delete(stored);
    if (set.size === 0) this.handlers.delete(event);
  }

  // @unit terminal.event-bus-emit Call every handler of an event, logging one that throws
  emit<K extends keyof TEvents>(event: K, payload: TEvents[K]): void {
    for (const stored of this.handlers.get(event) ?? []) {
      try {
        stored.handle(payload);
      } catch (error) {
        console.error(`[pane-ade] event handler for "${String(event)}" failed:`, error);
      }
    }
  }

  // @unit terminal.event-bus-remove-all Drop every handler of every event
  removeAll(): void {
    this.handlers.clear();
  }
}
