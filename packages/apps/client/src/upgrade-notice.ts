import { VERSION } from "@pane-ade/core";
import { type NotificationInput, notify, runCommand } from "@pane-ade/ui";
import type { UiClient } from "@pane-ade/ui/host";

const STORAGE_KEY = "pane-ade.upgrade-notice";

interface UpgradeNoticeDeps {
  /** The upgrade this browser last announced, as `<from>-><to>`, or null. */
  readonly announced: () => string | null;
  readonly remember: (upgrade: string) => void;
  readonly notify: (input: NotificationInput) => void;
}

const browserDeps: UpgradeNoticeDeps = {
  announced: () => localStorage.getItem(STORAGE_KEY),
  remember: (upgrade) => localStorage.setItem(STORAGE_KEY, upgrade),
  notify: (input) => void notify(input),
};

// @unit client.upgrade-notice Tell the user once that pane-ade was upgraded, and where to read what changed
// `server.info` names the version an upgrade replaced, on every run of the new one. The toast
// shows once per upgrade in this browser and opens the doctor, whose changelog lists the
// breaking changes and their migration steps.
export function watchUpgrade(
  client: Pick<UiClient, "socket" | "trpc">,
  deps: UpgradeNoticeDeps = browserDeps,
): () => void {
  return client.socket.onOpen(() => {
    client.trpc.query("server.info").then(
      ({ upgradedFrom }) => {
        if (upgradedFrom === null) return;
        const upgrade = `${upgradedFrom}->${VERSION}`;
        if (deps.announced() === upgrade) return;
        deps.remember(upgrade);
        deps.notify({
          severity: "info",
          key: "pane-ade.upgraded",
          message: `pane-ade was upgraded from ${upgradedFrom} to ${VERSION}`,
          details: "The doctor lists what changed and what to check.",
          timeoutMs: null,
          action: { label: "Open doctor", run: () => runCommand("pane.newDoctor") },
        });
      },
      // A failed query means the socket dropped; the next open asks again, and the server keeps
      // the upgrade for every run of this version, so the notice is not lost.
      () => undefined,
    );
  });
}
