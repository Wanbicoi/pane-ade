import type { UiClient } from "./client.ts";
import type { ClientState } from "./store.ts";

/*
 * NOTE: The one client runtime a page runs. It is created by the composition root
 * (`createUiClient`, then `createClientRuntime`) and installed here, so kernel
 * helpers and non-React pane code can resolve it without importing a store
 * or a socket singleton. A second runtime never replaces the first one's
 * handlers: it only becomes the active one for the shell.
 */
let active: UiClient | null = null;

// @unit ui.set-active-client Install or clear the page's one client runtime
export function setActiveClient(client: UiClient | null): void {
  active = client;
}

// @unit ui.active-client Resolve the installed client, failing before it exists
export function activeClient(): UiClient {
  if (!active) throw new Error("client runtime is not initialized");
  return active;
}

// @unit ui.client-state Read the shell state from the active client
export function clientState(): ClientState {
  // @call ui.active-client Resolve the client
  return activeClient().store.getState();
}

// @unit ui.subscribe-client Subscribe to the active client's shell state
export function subscribeClient(listener: (state: ClientState) => void): () => void {
  // @call ui.active-client Resolve the client
  return activeClient().store.subscribe(listener);
}
