import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadPaneAdeConfig } from "@pane-ade/composition/server";
import { ConfigService } from "@pane-ade/config";
import { createServices, type PaneAdeServices, shutdownServices } from "./services.ts";
import { removeScratch } from "./test-dir.ts";

const dirs: string[] = [];
const stacks: PaneAdeServices[] = [];

afterEach(async () => {
  for (const services of stacks.splice(0)) await shutdownServices(services);
  await Promise.all(dirs.splice(0).map(removeScratch));
});

async function boot(): Promise<PaneAdeServices> {
  const dir = mkdtempSync(join(tmpdir(), "pane-ade-stack-"));
  dirs.push(dir);
  const path = join(dir, "config.json");
  writeFileSync(path, "{}");
  const config = loadPaneAdeConfig({ path, overrides: { database: join(dir, "pane-ade.db") } });
  const configService = new ConfigService({ initial: config, reload: { load: () => config } });
  const services = await createServices(configService);
  stacks.push(services);
  return services;
}

// @unit server.independent-stacks Two boots in one process share no composition or application
// The catalog, server manifests and application are values created per
// boot; failing a pane in one stack must not change the other.
describe("independent service stacks", () => {
  test("two stacks do not share a catalog, manifests, failures or application", async () => {
    const first = await boot();
    const second = await boot();

    expect(first.composition).not.toBe(second.composition);
    expect(first.composition.catalog).not.toBe(second.composition.catalog);
    expect(first.application).not.toBe(second.application);

    first.composition.server.fail("terminal", "test failure");
    const firstIds = first.composition.server.manifests().map((manifest) => manifest.id);
    const secondIds = second.composition.server.manifests().map((manifest) => manifest.id);
    expect(firstIds).not.toContain("terminal");
    expect(secondIds).toContain("terminal");
  }, 60_000);
});
