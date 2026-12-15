import { useEffect, useState } from "react";
import type { SavedQueryList } from "../shared/methods.ts";
import { api, errorMessage } from "./api.ts";

/** The saved queries and the default columns of the config: loading, failed, or loaded. */
export type Saved =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; list: SavedQueryList };

/** The saved queries and the default columns of the config, fetched once. */
export function useSavedQueries(): Saved {
  const [saved, setSaved] = useState<Saved>({ state: "loading" });
  useEffect(() => {
    let live = true;
    api.call("savedQueries").then(
      (list) => {
        if (live) setSaved({ state: "ready", list });
      },
      (cause: unknown) => {
        if (live) setSaved({ state: "error", message: errorMessage(cause) });
      },
    );
    return () => {
      live = false;
    };
  }, []);
  return saved;
}
