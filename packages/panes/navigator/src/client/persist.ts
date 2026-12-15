import { MAX_REMOVES_LIMIT, MAX_STOPS_LIMIT, type Stop } from "../shared/index.ts";
import { saveHistory } from "./api.ts";
import type { TrailChange } from "./trail.ts";

const SAVE_DELAY_MS = 300;

interface Pending {
  upsert: Map<string, Stop>;
  remove: Set<string>;
  current: string | null;
}

interface HistorySaver {
  queue(change: Pick<TrailChange, "upsert" | "remove">, current: string | null): void;
  flush(): void;
}

// @unit navigator.history-saver Store history changes in small batches
// A stop recorded and then updated or dropped within the delay is sent once, as it ended. A batch
// over the server's per-call limit is split across calls.
export function createHistorySaver(send: typeof saveHistory = saveHistory): HistorySaver {
  let pending: Pending | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = (): void => {
    timer = undefined;
    if (!pending) return;
    const batch = pending;
    pending = null;
    const upserts = [...batch.upsert.values()];
    const removes = [...batch.remove];
    // The server refuses more than the limit in one call, so a long trim goes in pieces. The
    // pieces touch different stops and carry the same current one, so their order does not matter.
    do {
      send({
        upsert: upserts.splice(0, MAX_STOPS_LIMIT),
        remove: removes.splice(0, MAX_REMOVES_LIMIT),
        current: batch.current,
      });
    } while (upserts.length > 0 || removes.length > 0);
  };

  return {
    // @unit navigator.queue-save Queue what a step changed and which stop is current
    queue(change: Pick<TrailChange, "upsert" | "remove">, current: string | null): void {
      pending ??= { upsert: new Map(), remove: new Set(), current };
      for (const stop of change.upsert) {
        pending.upsert.set(stop.id, stop);
        pending.remove.delete(stop.id);
      }
      for (const id of change.remove) {
        pending.upsert.delete(id);
        pending.remove.add(id);
      }
      pending.current = current;
      timer ??= setTimeout(flush, SAVE_DELAY_MS);
    },
    flush(): void {
      clearTimeout(timer);
      flush();
    },
  };
}
