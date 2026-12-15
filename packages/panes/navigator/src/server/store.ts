import type { ServerManifest } from "@pane-ade/sdk/server";
import {
  type NavigatorLoad,
  type NavigatorSaveParams,
  type Stop,
  stopSchema,
} from "../shared/index.ts";

type Storage = Parameters<NonNullable<ServerManifest["activate"]>>[0]["storage"];

const STOP_PREFIX = "stop/";
const CURRENT_KEY = "current";

export interface NavigatorStore {
  load(): Promise<NavigatorLoad>;
  save(change: NavigatorSaveParams): Promise<void>;
}

// @unit navigator.store Keep the history tree in the pane's storage, one entry per stop
// A stop is one key, so recording a place writes that stop and nothing else, however
// long the history is. What is stored may be from an older pane, so a stop that no
// longer parses is skipped and the tree keeps what it can read.
export function createNavigatorStore(storage: Storage): NavigatorStore {
  return {
    // @unit navigator.store-load Read every stored stop and the current one
    async load() {
      const keys = await storage.list(STOP_PREFIX);
      const stored = await Promise.all(keys.map((key) => storage.get(key)));
      const stops = stored.flatMap((entry): Stop[] => {
        const parsed = stopSchema.safeParse(entry);
        return parsed.success ? [parsed.data] : [];
      });
      const current = await storage.get(CURRENT_KEY);
      const known = new Set(stops.map((stop) => stop.id));
      return {
        stops,
        current: typeof current === "string" && known.has(current) ? current : null,
      };
    },

    // @unit navigator.store-save Write the stops that changed, drop the ones that are gone
    async save({ upsert, remove, current }) {
      await Promise.all([
        ...upsert.map((stop) => storage.set(`${STOP_PREFIX}${stop.id}`, stop)),
        ...remove.map((id) => storage.delete(`${STOP_PREFIX}${id}`)),
      ]);
      // NOTE: Last, so a reader never finds a current stop whose entry is not there yet.
      if (current === null) await storage.delete(CURRENT_KEY);
      else await storage.set(CURRENT_KEY, current);
    },
  };
}
