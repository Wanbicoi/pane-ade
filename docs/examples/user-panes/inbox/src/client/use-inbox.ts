import { paneClient, reportError } from "@pane-ade/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import type { methods } from "../shared/methods.ts";

export const api = paneClient<typeof methods>("inbox");

export const fail = (cause: unknown): void => {
  reportError(cause, { source: "inbox" });
};

// The server pushes `inbox.changed` after every write; each open pane refetches.
export const changeListeners = new Set<() => void>();

/** Loads `load()` and again on every push; only the latest answer is kept. */
export function useLive<T>(load: () => Promise<T>): { data: T | undefined; refresh: () => void } {
  const [data, setData] = useState<T | undefined>(undefined);
  const latest = useRef(0);
  const refresh = useCallback(() => {
    latest.current += 1;
    const mine = latest.current;
    load().then((next) => {
      if (latest.current === mine) setData(next);
    }, fail);
  }, [load]);
  useEffect(() => {
    refresh();
    changeListeners.add(refresh);
    return () => {
      latest.current = -1;
      changeListeners.delete(refresh);
    };
  }, [refresh]);
  return { data, refresh };
}

export const listEntries = () => api.call("listEntries");
export const listTags = () => api.call("listTags");
export const createTag = (name: string) => api.call("createTag", { name });

/**
 * The capture command asks the composer to take focus. It may not be mounted yet (the pane is
 * opening), so the request waits in `pending` until a composer mounts or is already listening.
 */
export const capture = { pending: false, listeners: new Set<() => void>() };
