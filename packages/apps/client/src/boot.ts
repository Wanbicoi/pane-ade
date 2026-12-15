import { CLIENT_MANIFESTS } from "@pane-ade/composition/client";
import { type ClientRuntime, reportError } from "@pane-ade/ui";
import {
  createClientRuntime,
  createUiClient,
  reportPaneError,
  satisfyRequires,
  type UiClient,
} from "@pane-ade/ui/host";
import { builtinManifest } from "./builtin.tsx";
import { loadClientPanes } from "./panes.ts";

// @unit client.composition-root Compose the client panes
// Kernel-owned views (agents, workspaces) come first; pane
// manifests come from the generated client registry, so adding a pane
// never edits this file. User panes load first and may replace a built-in.
// The caller creates the client bundle (store, push, socket, tRPC) and the
// runtime composes the pane registry around it.
export async function boot(client: UiClient = createUiClient()): Promise<ClientRuntime> {
  // @call client.load-panes Load the user panes
  const user = await loadClientPanes();
  // @call ui.satisfy-requires Leave out the panes whose required panes are missing
  const { active, dropped } = satisfyRequires(
    [
      builtinManifest,
      ...CLIENT_MANIFESTS.filter((manifest) => !user.replaced.has(manifest.id)),
      ...user.manifests,
    ],
    user.replaced,
  );
  for (const { id, missing } of dropped) {
    const message = `${id} is not loaded: it requires ${missing.join(", ")}`;
    reportError(message, { severity: "warning", source: `pane.${id}`, key: `pane.${id}` });
    reportPaneError(id, message);
  }
  // @call ui.create-client-runtime Compose the pane contracts
  const runtime = createClientRuntime(active, {}, user.catalog.commands.commands, client);
  return runtime;
}
