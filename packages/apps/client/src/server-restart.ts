import type { UiClient } from "@pane-ade/ui/host";

// @unit client.reload-on-restart Reload the shell when the socket reconnects to a restarted server
// Each socket open asks the server for its `startedAt`. The first answer is
// the baseline; a later answer with another value means a new server process
// is serving this page, so the shell reloads once and boots from it. A failed
// query keeps the baseline unset and is retried on the next open, so a network
// blip does not reload the page.
export function watchServerRestart(
  client: Pick<UiClient, "socket" | "trpc">,
  reload: () => void = () => window.location.reload(),
): () => void {
  let startedAt: string | null = null;
  let active = true;
  let reloaded = false;
  const off = client.socket.onOpen(() => {
    client.trpc.query("server.info").then(
      (info) => {
        if (!active || reloaded) return;
        if (startedAt !== null && info.startedAt !== startedAt) {
          reloaded = true;
          reload();
          return;
        }
        startedAt = info.startedAt;
      },
      () => undefined,
    );
  });
  return () => {
    active = false;
    off();
  };
}
