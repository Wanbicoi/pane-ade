import { ClientProvider, getRuntime } from "@pane-ade/ui/host";
import type { ReactElement } from "react";
import { App } from "../src/App.tsx";

/*
 * The shell as the docs generator renders it: the same runtime `boot` built,
 * put in React scope the way `main.tsx` does.
 */
export function Shell(): ReactElement {
  return (
    <ClientProvider runtime={getRuntime()}>
      <App />
    </ClientProvider>
  );
}

export function withClient(node: ReactElement): ReactElement {
  return <ClientProvider runtime={getRuntime()}>{node}</ClientProvider>;
}
