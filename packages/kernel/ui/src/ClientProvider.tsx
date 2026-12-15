import { createContext, type ReactElement, type ReactNode } from "react";
import type { ClientRuntime } from "./runtime.ts";

export const ClientContext = createContext<ClientRuntime | null>(null);

interface ClientProviderProps {
  runtime: ClientRuntime;
  children: ReactNode;
}

// @unit ui.client-provider Put the client runtime in React scope
// The composition root creates the runtime once and mounts it here.
// Panes and shell components read state and the pane registry through
// the hooks, never through a module-level singleton.
export function ClientProvider({ runtime, children }: ClientProviderProps): ReactElement {
  return <ClientContext.Provider value={runtime}>{children}</ClientContext.Provider>;
}
