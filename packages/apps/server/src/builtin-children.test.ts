import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  conformanceSuite,
  conformanceSuiteIds,
  loadPaneAdeConfig,
  SERVER_MANIFESTS,
} from "@pane-ade/composition/server";
import { ConfigService } from "@pane-ade/config";
import { runConformance } from "@pane-ade/sdk/server";
import { createServices, type PaneAdeServices, shutdownServices } from "./services.ts";
import { removeScratch } from "./test-dir.ts";

let dir: string;
let services: PaneAdeServices | null = null;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "pane-ade-builtin-children-")));
  writeFileSync(join(dir, "config.json"), "{}");
});

afterEach(async () => {
  if (services) await shutdownServices(services);
  services = null;
  await removeScratch(dir);
});

async function boot(): Promise<PaneAdeServices> {
  const config = loadPaneAdeConfig({
    path: join(dir, "config.json"),
    overrides: { database: join(dir, "pane-ade.db") },
  });
  const configService = new ConfigService({ initial: config, reload: { load: () => config } });
  services = await createServices(configService);
  return services;
}

const declaredServiceIds = [
  ...new Set(
    SERVER_MANIFESTS.flatMap((manifest) => (manifest.provides ?? []).map((key) => key.id)),
  ),
].sort();

describe("built-in services running as child processes", () => {
  test("every declared service has a conformance suite", () => {
    expect(declaredServiceIds.filter((id) => !conformanceSuiteIds().includes(id))).toEqual([]);
    expect([...conformanceSuiteIds()].sort()).toEqual(declaredServiceIds);
  });

  for (const id of declaredServiceIds) {
    test.skipIf(process.platform === "win32" && id === "terminal")(
      `${id} passes its conformance suite through the kernel`,
      async () => {
        const running = await boot();
        const suite = conformanceSuite(id);
        if (!suite) throw new Error(`${id} has no suite`);
        const service = running.registry.get({ id });
        expect(service).toBeDefined();
        const results = await runConformance(suite, service);
        expect(results.filter((result) => !result.ok)).toEqual([]);
      },
      60_000,
    );
  }
});
