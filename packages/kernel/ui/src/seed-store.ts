import type { StoreApi } from "zustand";
import { activeClient } from "./active.ts";
import type { ClientState } from "./store.ts";

// @unit ui.seed-store Put state into any zustand store for a server render
/**
 * NOTE: Put state into a zustand store for a server render.
 *
 * Server rendering reads a store's initial state rather than its live state, so
 * `setState` alone is invisible to `renderToStaticMarkup`. Pane fixtures use
 * this for their own stores; the shell's store uses `seedClientState`.
 */
export function seedStore<S extends object>(store: StoreApi<S>, patch: Partial<S>): void {
  store.setState(patch);
  Object.assign(store.getInitialState(), patch);
}

// @unit ui.seed-client-state Put state into the active client store for a server render
// The css-hooks docs generator and tests that render the shell to
// static markup use this instead of reaching for the store object.
export function seedClientState(patch: Partial<ClientState>): void {
  // @call ui.seed-store Seed the active client's store
  seedStore(activeClient().store, patch);
}
