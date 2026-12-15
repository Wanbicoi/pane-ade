// @unit loader.event-pump Deliver events in order through a bounded buffer
// A burst larger than `capacity` drops the oldest events and, once the
// queue drains, reports one resync so the consumer refetches state instead of
// trusting a stream with a hole in it.
export function createEventPump<T>(options: {
  deliver(item: T): void;
  onResync(): void;
  capacity?: number;
}): { push(item: T): void; dispose(): void } {
  const capacity = options.capacity ?? 1000;
  const queue: T[] = [];
  let scheduled = false;
  let dropped = false;
  let disposed = false;

  function drain(): void {
    scheduled = false;
    if (disposed) return;
    while (queue.length > 0) {
      const item = queue.shift();
      if (item === undefined) continue;
      // NOTE: A failing delivery (the consumer's pipe closed) must not escape into a microtask.
      try {
        options.deliver(item);
      } catch {}
    }
    if (dropped) {
      dropped = false;
      try {
        options.onResync();
      } catch {}
    }
  }

  return {
    push(item) {
      if (disposed) return;
      if (queue.length >= capacity) {
        queue.shift();
        dropped = true;
      }
      queue.push(item);
      if (!scheduled) {
        scheduled = true;
        queueMicrotask(drain);
      }
    },
    dispose() {
      disposed = true;
      queue.length = 0;
    },
  };
}
