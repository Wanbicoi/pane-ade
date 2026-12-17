import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bunCommandRunner } from "@pane-ade/sdk/server";
import { z } from "zod";
import { loadUserPanes, type UserPaneHost } from "./load.ts";
import { captureLog } from "./test-support.ts";

const EXAMPLE = join(import.meta.dir, "../../../../docs/examples/user-panes/scheduled");
const jobSchema = z.object({
  id: z.string(),
  title: z.string(),
  cron: z.string(),
  code: z.string(),
  createdAt: z.string(),
  nextRunAt: z.string().nullable(),
  lastRunAt: z.string().nullable(),
});

let configDir: string;
let host: UserPaneHost | undefined;

async function load() {
  const logged = captureLog();
  host = await loadUserPanes({
    configDir,
    builtinIds: [],
    selection: { slots: {}, disabled: [] },
    safeMode: false,
    now: Date.now,
    env: process.env,
    runner: bunCommandRunner,
    bridge: async () => ({
      listWorkspaces: async () => [],
      resolveInWorkspace: async (_id, path) => path,
      systemDatabasePath: async () => ":memory:",
    }),
  });
  const pane = host.pane("scheduled");
  if (!pane?.server) throw new Error("the scheduled example pane did not load");
  return { logged, pane, server: pane.server };
}

async function rejection(call: Promise<unknown>): Promise<string> {
  try {
    await call;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "the call did not fail";
}

beforeEach(() => {
  configDir = mkdtempSync(join(tmpdir(), "pane-ade-scheduled-"));
  const paneDir = join(configDir, "user-panes", "scheduled");
  cpSync(EXAMPLE, paneDir, {
    recursive: true,
    filter: (path) => !path.split(/[\\/]/).includes("node_modules"),
  });
  mkdirSync(join(paneDir, "node_modules"), { recursive: true });
  cpSync(join(EXAMPLE, "node_modules", "croner"), join(paneDir, "node_modules", "croner"), {
    recursive: true,
  });
});

afterEach(async () => {
  await host?.dispose();
  host = undefined;
  rmSync(configDir, { recursive: true, force: true });
});

describe("the scheduled example pane", () => {
  test("loads its pane type and bundles its client", async () => {
    const { logged, pane } = await load();
    expect(logged.entries().filter((entry) => entry.level === "error")).toEqual([]);
    expect(Object.keys(pane.manifest.panes ?? {})).toEqual(["scheduled"]);
    expect((await pane.clientCode())?.ok).toBe(true);
  }, 60_000);

  test("creates, lists, and removes cron jobs through server methods", async () => {
    const { server } = await load();
    const created = jobSchema.parse(
      await server.call("create", {
        title: "Run output example",
        cron: "0 0 1 1 *",
        code: 'console.log("run output")',
      }),
    );
    expect(created).toMatchObject({
      title: "Run output example",
      cron: "0 0 1 1 *",
      code: 'console.log("run output")',
    });
    expect(await server.call("list", {})).toEqual([created]);
    expect(await server.call("history", {})).toEqual([]);
    expect(await server.call("remove", { id: created.id })).toBe(true);
    expect(await server.call("list", {})).toEqual([]);
  }, 60_000);

  test("rejects an invalid cron expression", async () => {
    const { server } = await load();
    expect(
      await rejection(
        server.call("create", {
          title: "Invalid cron example",
          cron: "not cron",
          code: "console.log(1)",
        }),
      ),
    ).not.toBe("the call did not fail");
  }, 60_000);

  test("requires a non-empty title of at most 120 characters", async () => {
    const { server } = await load();
    const base = { cron: "0 0 1 1 *", code: "console.log(1)" };
    expect(await rejection(server.call("create", { ...base, title: "  " }))).not.toBe(
      "the call did not fail",
    );
    expect(await rejection(server.call("create", { ...base, title: "x".repeat(121) }))).not.toBe(
      "the call did not fail",
    );
    expect(await rejection(server.call("create", base))).not.toBe("the call did not fail");
  }, 60_000);

  test("keeps jobs when the pane server restarts", async () => {
    const first = await load();
    const created = jobSchema.parse(
      await first.server.call("create", {
        title: "Restart persistence example",
        cron: "0 9 * * 1-5",
        code: "console.log(process.env.PANE_ADE_TASK_ID)",
      }),
    );
    await host?.dispose();
    host = undefined;
    const second = await load();
    expect(await second.server.call("list", {})).toEqual([created]);
  }, 60_000);
});
