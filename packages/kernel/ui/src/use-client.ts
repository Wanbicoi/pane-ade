import { useContext } from "react";
import { useStore as useZustandStore } from "zustand";
import { ClientContext } from "./ClientProvider.tsx";
import type { ClientRuntime } from "./runtime.ts";
import type { ClientState } from "./store.ts";

// @unit ui.use-client Read the composed client runtime from the provider
export function useClient(): ClientRuntime {
  const runtime = useContext(ClientContext);
  if (!runtime) throw new Error("useClient must be used inside <ClientProvider>");
  return runtime;
}

// @unit ui.use-client-state Read a slice of the shell state
// This is the published way for a pane to see shell state: a
// selector over the runtime's store, subscribed for this component only.
export function useClientState<T>(selector: (state: ClientState) => T): T {
  const runtime = useClient();
  return useZustandStore(runtime.client.store, selector);
}
