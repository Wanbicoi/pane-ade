import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { conformanceSuite, loadPaneAdeConfig } from "@pane-ade/composition/server";
import { ConfigService } from "@pane-ade/config";
import { scaffoldPane } from "@pane-ade/loader";
import { runConformance } from "@pane-ade/sdk/server";
import { loadPanes, type PanePackageRuntime } from "./panes.ts";
import { createServices, type PaneAdeServices, shutdownServices } from "./services.ts";
import { removeScratch } from "./test-dir.ts";

const BUILTIN_GIT_SERVICE = join(import.meta.dir, "../../../panes/git/src/server/service.ts");

let dir: string;
let runtime: PanePackageRuntime | null = null;
let services: PaneAdeServices | null = null;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "pane-ade-git-replacement-")));
});

afterEach(async () => {
  if (services) await shutdownServices(services);
  services = null;
  await runtime?.dispose();
  runtime = null;
  await removeScratch(dir);
});

function writeReplacement(sharedContract: string): string {
  scaffoldPane({ configDir: dir, id: "my-git", slot: "git" });
  const pane = join(dir, "user-panes/my-git");
  writeFileSync(
    join(pane, "package.json"),
    JSON.stringify({
      name: "my-git",
      version: "0.1.0",
      "pane-ade": {
        id: "my-git",
        slot: "git",
        contract: "2.0",
        themes: [{ name: "T", css: "./t.css", scheme: "dark" }],
        provides: ["git"],
        requires: ["kernel"],
      },
    }),
  );
  const shared = join(pane, "src/shared/index.ts");
  writeFileSync(
    shared,
    `import { CONTRACT_VERSION, emptyPaneDefinition } from "@pane-ade/sdk";
${sharedContract}
export const manifest = {
  id: "my-git", version: "0.1.0", contract: CONTRACT_VERSION,
  panes: { "my-git": emptyPaneDefinition("my-git") }, commands: [],
};
`,
  );
  writeFileSync(
    join(pane, "src/server/index.ts"),
    `import { GIT } from "@pane-ade/contracts/git";
import { KERNEL, kernelHost } from "@pane-ade/sdk";
import { defineServerPane, provideService } from "@pane-ade/sdk/server";
import { createGitService } from ${JSON.stringify(BUILTIN_GIT_SERVICE)};
export default defineServerPane({
  services: (ctx) => [
    provideService(
      GIT,
      createGitService((hostId) => kernelHost(ctx.services.get(KERNEL), hostId)),
    ),
  ],
});
`,
  );
  const config = join(dir, "config.json");
  writeFileSync(config, JSON.stringify({ userPanes: { slots: { git: "my-git" } } }));
  return config;
}

async function boot(config: string) {
  runtime = await loadPanes({ path: config });
  const loaded = loadPaneAdeConfig(
    { path: config, overrides: { database: join(dir, "pane-ade.db") } },
    runtime.composition,
  );
  const configService = new ConfigService({ initial: loaded, reload: { load: () => loaded } });
  services = await createServices(configService, runtime);
  return services;
}

describe("replacing the git built-in with a child process", () => {
  test("dependents get the child's service and it passes the conformance suite", async () => {
    const config = writeReplacement(
      `export { GIT_CONTRACT as contract } from "@pane-ade/contracts/git";`,
    );
    const running = await boot(config);

    const ids = running.composition.server.manifests().map((manifest) => manifest.id);
    expect(ids).toContain("my-git");
    expect(ids).not.toContain("git");

    const git = running.registry.get({ id: "git" });
    expect(git).toBeDefined();
    const suite = conformanceSuite("git");
    if (!suite) throw new Error("git has a conformance suite");
    const results = await runConformance(suite, git);
    expect(results.filter((result) => !result.ok)).toEqual([]);
  }, 60_000);

  test("a replacement built against an incompatible contract is refused and the built-in stays", async () => {
    const config = writeReplacement(
      `import { defineContract } from "@pane-ade/sdk";
const any = { safeParse: (raw) => ({ success: true, data: raw }) };
export const contract = defineContract({ id: "git", version: { major: 99, minor: 0 }, methods: { listChanges: { params: any, result: any } } });`,
    );
    const running = await boot(config);
    const ids = running.composition.server.manifests().map((manifest) => manifest.id);
    expect(ids).toContain("git");
    expect(ids).not.toContain("my-git");
  }, 60_000);
});
