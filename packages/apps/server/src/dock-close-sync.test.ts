import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadPaneAdeConfig } from "@pane-ade/composition/server";
import { ConfigService } from "@pane-ade/config";
import { type Surface, stacksOf } from "@pane-ade/core";
import { startLiveSync } from "./live-sync.ts";
import { createServices, type PaneAdeServices, shutdownServices } from "./services.ts";
import { removeScratch } from "./test-dir.ts";
import { dockPanes } from "./test-surfaces.ts";
import { WsHub } from "./ws.ts";

function paneIdsIn(
  stack: { tabs: readonly ({ pane: string } | { id: string })[] } | null | undefined,
): string[] {
  return (stack?.tabs ?? []).flatMap((tab) => ("pane" in tab ? [tab.pane] : []));
}

setDefaultTimeout(30_000);

let dir: string;
let services: PaneAdeServices | null = null;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pane-ade-dock-close-"));
});

afterEach(async () => {
  if (services) await shutdownServices(services);
  services = null;
  await removeScratch(dir);
});

test("closing a dock pane pushes sides the client can show without it", async () => {
  const layout = {
    dock: [
      {
        side: "left",
        split: "vertical",
        panes: [{ tabs: ["workspaces", "search"] }, "workspaces"],
      },
    ],
  };
  writeFileSync(join(dir, "config.json"), JSON.stringify({ layout }));
  const config = loadPaneAdeConfig({
    path: join(dir, "config.json"),
    overrides: { database: join(dir, "pane-ade.db") },
  });
  const configService = new ConfigService({ initial: config, reload: { load: () => config } });
  services = await createServices(configService);

  const frames: {
    method: string;
    params: { surface?: Surface; surfaceId?: string; panes?: { id: string }[] };
  }[] = [];
  const hub = new WsHub();
  hub.clients.add({
    readyState: 1,
    send: (data: string) => frames.push(JSON.parse(data)),
    close: () => {},
  } as never);
  const sync = startLiveSync({ hub, services, configService });

  const before = await dockPanes(services);
  const victim = before[0];
  if (!victim) throw new Error("no dock pane seeded");
  await services.application.closePane(victim.id);
  // NOTE: A snapshot queues behind every pending projection, so awaiting it drains the pushes the close caused.
  await sync.snapshot();

  // Each side's last push is what the client shows for it.
  const sides = new Map<string, { panes: { id: string }[]; root: Surface["root"] }>();
  for (const frame of frames) {
    if (frame.method === "state.panes" && frame.params.surfaceId?.startsWith("dock:")) {
      const entry = sides.get(frame.params.surfaceId) ?? { panes: [], root: null };
      sides.set(frame.params.surfaceId, { ...entry, panes: frame.params.panes ?? [] });
    }
    if (frame.method === "state.surface" && frame.params.surface?.kind === "dock") {
      const entry = sides.get(frame.params.surface.id) ?? { panes: [], root: null };
      sides.set(frame.params.surface.id, { ...entry, root: frame.params.surface.root });
    }
  }
  const sent = [...sides.values()];
  const placed = sent.flatMap((side) => stacksOf(side.root).flatMap((stack) => paneIdsIn(stack)));
  expect(sent.flatMap((side) => side.panes).map((pane) => pane.id)).not.toContain(victim.id);
  expect(placed).not.toContain(victim.id);
  // Every dock pane the client is told about is placed in the tree it is told about.
  for (const side of sent) for (const pane of side.panes) expect(placed).toContain(pane.id);
});
