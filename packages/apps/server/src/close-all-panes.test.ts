import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadPaneAdeConfig } from "@pane-ade/composition/server";
import { ConfigService } from "@pane-ade/config";
import { createServices, type PaneAdeServices, shutdownServices } from "./services.ts";
import { removeScratch } from "./test-dir.ts";
import { dockPanes } from "./test-surfaces.ts";

setDefaultTimeout(30_000);

let dir: string;
let services: PaneAdeServices | null = null;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pane-ade-close-all-"));
});

afterEach(async () => {
  if (services) await shutdownServices(services);
  services = null;
  await removeScratch(dir);
});

test("closing all panes leaves the dock alone", async () => {
  const layout = { dock: [{ side: "left", panes: ["workspaces", "search"] }] };
  writeFileSync(join(dir, "config.json"), JSON.stringify({ layout }));
  const config = loadPaneAdeConfig({
    path: join(dir, "config.json"),
    overrides: { database: join(dir, "pane-ade.db") },
  });
  const configService = new ConfigService({ initial: config, reload: { load: () => config } });
  services = await createServices(configService);

  const dockBefore = (await dockPanes(services)).map((pane) => pane.id);
  expect(dockBefore.length).toBeGreaterThan(0);

  const closed = await services.application.closeAllPanes();

  expect(closed).toBe(0);
  const dockAfter = (await dockPanes(services)).map((pane) => pane.id);
  expect(dockAfter).toEqual(dockBefore);
});

test("closing all panes in a workspace with none closes nothing", async () => {
  writeFileSync(join(dir, "config.json"), JSON.stringify({}));
  const config = loadPaneAdeConfig({
    path: join(dir, "config.json"),
    overrides: { database: join(dir, "pane-ade.db") },
  });
  const configService = new ConfigService({ initial: config, reload: { load: () => config } });
  services = await createServices(configService);

  const closed = await services.application.closeAllPanes("no-such-workspace");

  expect(closed).toBe(0);
});
