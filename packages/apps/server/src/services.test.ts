import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAppRouter, loadPaneAdeConfig } from "@pane-ade/composition/server";
import { ConfigService } from "@pane-ade/config";
import { readDoctorFacts } from "./doctor-facts.ts";
import { bootstrap, createServices, type PaneAdeServices, shutdownServices } from "./services.ts";
import { removeScratch } from "./test-dir.ts";

let dir: string;
let services: PaneAdeServices | null = null;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pane-ade-services-"));
  writeFileSync(join(dir, "config.json"), "{}");
});

afterEach(async () => {
  if (services) await shutdownServices(services);
  services = null;
  await removeScratch(dir);
});

/*
 * NOTE: The tRPC router is built from the service bag, so a pane that reads a
 * service from another pane (explorer and git) only sees it if the bag carries it. This
 * runs the real composition to catch a service that is created but not passed
 * on, which unit tests with injected deps cannot see.
 */
describe("composed services reach the routers", () => {
  test("explorer reports git changes for a real repository", async () => {
    const repo = join(dir, "repo");
    execFileSync("git", ["init", "-q", repo]);
    writeFileSync(join(repo, "a.txt"), "one\n");
    execFileSync("git", ["-C", repo, "add", "."]);
    execFileSync("git", [
      "-C",
      repo,
      "-c",
      "user.email=t@t",
      "-c",
      "user.name=t",
      "commit",
      "-qm",
      "init",
    ]);
    writeFileSync(join(repo, "a.txt"), "two\n");

    const config = loadPaneAdeConfig({
      path: join(dir, "config.json"),
      overrides: { database: join(dir, "pane-ade.db") },
    });
    const configService = new ConfigService({ initial: config, reload: { load: () => config } });
    services = await createServices(configService);
    const workspace = await services.workspaces.add(repo);

    const router = createAppRouter({
      ...services,
      config,
      setColorScheme: async () => {},
      paneReport: () => [],
      callUserPane: async () => null,
      reloadUserPane: async () => [],
      doctorFacts: () => readDoctorFacts({ config, configService, upgradedFrom: null }),
      safeMode: false,
      upgradedFrom: null,
      broadcast: () => {},
      app: services.application,
    });
    // NOTE: Pane routers are mounted dynamically, so the merged router is untyped there.
    const caller = router.createCaller({}) as unknown as {
      explorer: {
        gitChanges(input: {
          workspaceId: string;
          root: string;
        }): Promise<{ repo: boolean; changes: unknown[] }>;
      };
    };
    const result = await caller.explorer.gitChanges({ workspaceId: workspace.id, root: repo });
    expect(result.repo).toBe(true);
    expect(result.changes).toEqual([
      { path: "a.txt", status: "modified", stats: { added: 1, deleted: 1 } },
    ]);
  });
});

describe("workspace layout", () => {
  async function composed() {
    const config = loadPaneAdeConfig({
      path: join(dir, "config.json"),
      overrides: { database: join(dir, "pane-ade.db") },
    });
    const configService = new ConfigService({ initial: config, reload: { load: () => config } });
    services = await createServices(configService);
    return { app: services.application, services };
  }

  test("a plain workspace has no panes and no layout", async () => {
    const { app, services } = await composed();
    const workspace = await app.addWorkspace(dir);
    expect(await services.layout.listPanes(workspace.id)).toEqual([]);
    expect((await services.surfaces.get(workspace.id))?.root).toBeNull();
  });

  test("bootstrap creates an active workspace with no panes and no layout", async () => {
    const { services } = await composed();
    await bootstrap(services, dir);
    const workspaces = await services.workspaces.list();
    expect(workspaces).toHaveLength(1);
    const id = workspaces[0]?.id ?? "";
    expect(await services.workspaces.getActiveId()).toBe(id);
    expect(await services.layout.listPanes(id)).toEqual([]);
    expect((await services.surfaces.get(id))?.root).toBeNull();
  });
});
