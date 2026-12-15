import { PANE_CHILDREN } from "./children.generated.ts";

/*
 * The built-in children by id, the ids `process.child` in a server manifest names. Each entry
 * imports its module when a child runs it, so a child loads only its own pane; this file
 * imports no manifest.
 */
export const BUILTIN_CHILDREN: Readonly<Record<string, () => Promise<unknown>>> = {
  search: () => import("@pane-ade/search/child"),
  ...PANE_CHILDREN,
};
