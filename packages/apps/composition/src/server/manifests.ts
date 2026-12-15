import type { ServerManifest } from "@pane-ade/sdk/server";
import { searchServerManifest } from "@pane-ade/search/server";
import { SERVER_MANIFESTS as BUILTIN_SERVER_MANIFESTS } from "./registry.generated.ts";

// NOTE: The registry holds manifests typed for their own deps bag, so it cannot name
// any of them; `Deps` is bivariant, so a specific manifest still fits this slot.
type AnyServerManifest = ServerManifest<unknown>;

/*
 * The server-side counterpart of the shared pane set: user panes can
 * fill the slot of a built-in server port or add a new one. Built-ins stay the
 * fallback, so an empty set keeps the app exactly as shipped.
 */
export interface ServerPaneSet {
  readonly replace?: Readonly<Record<string, AnyServerManifest>>;
  readonly add?: readonly AnyServerManifest[];
}

/*
 * @summary The server manifests one boot runs, and the ones that failed
 * @details A value, not a module global: each boot creates its own, so two
 * | service stacks in one process never share failures or replacements.
 */
export interface ServerPaneRegistry {
  manifests(): readonly AnyServerManifest[];
  // @unit composition.fail-server-pane Keep a pane that could not start out of the running app
  // Its router, routes, publishers and pane runtimes disappear; the
  // rest of the app keeps running. The reason is logged once.
  fail(id: string, reason: string): void;
}

const builtins = BUILTIN_SERVER_MANIFESTS;

const kernelManifests: readonly AnyServerManifest[] = [searchServerManifest];

// @unit composition.install-server-panes Compose the server manifests for one boot
// A replaced slot drops the built-in manifest entirely, including its
// router, routes, publishers, pane runtimes, and config section.
export function createServerPaneRegistry(set: ServerPaneSet = {}): ServerPaneRegistry {
  const replaced = new Set(Object.keys(set.replace ?? {}));
  const active: readonly AnyServerManifest[] = [
    ...kernelManifests,
    ...builtins.filter((manifest) => !replaced.has(manifest.id)),
    ...Object.values(set.replace ?? {}),
    ...(set.add ?? []),
  ];
  const failed = new Map<string, string>();
  return {
    manifests: () => active.filter((manifest) => !failed.has(manifest.id)),
    fail(id, reason) {
      failed.set(id, reason);
      console.error(`[pane-ade] pane "${id}" not started: ${reason}`);
    },
  };
}
