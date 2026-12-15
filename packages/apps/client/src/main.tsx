import {
  ClientProvider,
  createUiClient,
  ErrorBoundary,
  NotificationStack,
} from "@pane-ade/ui/host";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./App.tsx";
import { boot } from "./boot.ts";
import { restoreBootCache } from "./boot-cache.ts";
import { ShellBoundary } from "./ShellBoundary.tsx";

// @unit client.main Start the web shell
// Mounts the React shell into `#root` and renders the pane-ade app. The
// client bundle is created here, composed into a runtime by `boot`, and
// handed to the tree through `ClientProvider`. The toast stack sits beside
// the app so a failure can show while the shell is still loading.
async function main() {
  const rootElement = document.getElementById("root");
  if (!rootElement) throw new Error("missing #root element");

  // @call client.boot-cache Repaint the last known shell
  const client = createUiClient();
  restoreBootCache(client.store);
  // @call client.composition-root Compose the UI panes
  const runtime = await boot(client);

  createRoot(rootElement).render(
    <StrictMode>
      <ErrorBoundary label="notifications" inline>
        <NotificationStack />
      </ErrorBoundary>
      <ClientProvider runtime={runtime}>
        {/* @call client.app Render the pane-ade shell */}
        <ShellBoundary>
          <App />
        </ShellBoundary>
      </ClientProvider>
    </StrictMode>,
  );
}

void main();
