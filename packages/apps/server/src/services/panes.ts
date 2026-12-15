import type { Pane } from "@pane-ade/core";
import { createPaneStore, type PaneAdeDatabase } from "@pane-ade/db";
import type { DisposableStore, ServerManifest } from "@pane-ade/sdk/server";

interface StartPanesOptions {
  started: readonly ServerManifest<unknown>[];
  db: PaneAdeDatabase;
  disposers: DisposableStore;
  paneCloseHooks: ((pane: Pane) => Promise<void>)[];
}

// @unit server.start-panes Activate the providers that started
// Activation failures are logged and leave the pane out of the
// running set rather than failing the whole boot.
export async function startPanes(options: StartPanesOptions): Promise<void> {
  // NOTE: Sequential: activation is the provider order, and each pane's hooks push
  // into the shared lists the boot reads right after.
  for (const manifest of options.started) {
    try {
      await manifest.activate?.({
        storage: createPaneStore(options.db, manifest.id),
        onPaneClose: (handler: (paneId: string) => void | Promise<void>) => {
          options.paneCloseHooks.push((pane) => Promise.resolve(handler(pane.id)));
        },
        onDispose: (handler: () => void | Promise<void>) => {
          options.disposers.add(() => void handler());
        },
      });
    } catch (error) {
      console.error(`[pane-ade] pane "${manifest.id}" failed to activate:`, error);
    }
  }
}
