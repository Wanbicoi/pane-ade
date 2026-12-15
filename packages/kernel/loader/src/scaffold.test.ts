import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bunCommandRunner, type CommandRunner } from "@pane-ade/sdk/server";
import { z } from "zod";
import { ctlGuide, ensureConfigRepo, writeAgentGuide } from "./config-folder.ts";
import { loadUserPanes, type UserPaneHost } from "./load.ts";
import { scaffoldPane } from "./scaffold.ts";
import { captureLog } from "./test-support.ts";

let configDir: string;
let host: UserPaneHost | null = null;

beforeEach(() => {
  configDir = mkdtempSync(join(tmpdir(), "pane-ade-scaffold-"));
});

afterEach(async () => {
  await host?.dispose();
  host = null;
  rmSync(configDir, { recursive: true, force: true });
});

async function loadScaffolded(id: string, slot?: string) {
  scaffoldPane({ configDir, id, slot });
  const logged = captureLog();
  host = await loadUserPanes({
    configDir,
    builtinIds: ["explorer", "terminal"],
    selection: { slots: slot ? { [slot]: id } : {}, disabled: [] },
    safeMode: false,
    now: Date.now,
    env: process.env,
    runner: bunCommandRunner,
    bridge: async () => ({
      listWorkspaces: async () => [
        {
          id: "w",
          name: "demo",
          host: "local",
          icon: "folder-open",
          path: "/tmp",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      resolveInWorkspace: async (_id, path) => path,
      systemDatabasePath: async () => ":memory:",
    }),
  });
  return { host, logged };
}

describe("scaffoldPane", () => {
  test("a new additive pane loads, serves a client, and answers its server", async () => {
    const { host: loaded, logged } = await loadScaffolded("notes");
    const pane = loaded.pane("notes");
    expect(logged.entries().filter((entry) => entry.level === "error")).toEqual([]);
    expect(pane?.manifest.panes).toHaveProperty("notes");
    expect(await pane?.server?.call("hello", null)).toEqual({
      pane: "notes",
      workspaces: ["demo"],
    });
    expect((await pane?.clientCode())?.ok).toBe(true);
  });

  test("a slot pane takes the built-in's pane type and command names", async () => {
    const { host: loaded } = await loadScaffolded("my-explorer", "explorer");
    const manifest = loaded.pane("my-explorer")?.manifest;
    expect(Object.keys(manifest?.panes ?? {})).toEqual(["explorer"]);
    expect((manifest?.commands ?? []).map((command) => command.id)).toEqual([
      "pane.newExplorer",
      "explorer.open",
    ]);
  });

  test("declares every type package its tsconfig asks for, so tsc runs after bun install", () => {
    const { dir } = scaffoldPane({ configDir, id: "typed" });
    const read = (name: string): unknown => JSON.parse(readFileSync(join(dir, name), "utf8"));
    const { devDependencies } = z
      .object({ devDependencies: z.record(z.string(), z.string()) })
      .parse(read("package.json"));
    const { compilerOptions } = z
      .object({ compilerOptions: z.object({ types: z.array(z.string()) }) })
      .parse(read("tsconfig.json"));
    for (const type of compilerOptions.types) {
      expect(Object.keys(devDependencies)).toContain(`@types/${type}`);
    }
  });

  test("pins react to the pane's own types, so tsc sees one copy beside the host's sources", () => {
    const { dir } = scaffoldPane({ configDir, id: "pinned" });
    const { compilerOptions } = z
      .object({ compilerOptions: z.object({ paths: z.record(z.string(), z.array(z.string())) }) })
      .parse(JSON.parse(readFileSync(join(dir, "tsconfig.json"), "utf8")));
    expect(compilerOptions.paths.react).toEqual(["./node_modules/@types/react"]);
    expect(compilerOptions.paths["react/*"]).toEqual(["./node_modules/@types/react/*"]);
  });

  test("refuses an invalid id and an existing folder", () => {
    expect(() => scaffoldPane({ configDir, id: "Bad_Id" })).toThrow("lowercase");
    scaffoldPane({ configDir, id: "once" });
    expect(() => scaffoldPane({ configDir, id: "once" })).toThrow("already exists");
  });
});

describe("config folder", () => {
  test("the agent guide is written once and never overwritten", () => {
    expect(writeAgentGuide(configDir)).toBe(true);
    expect(readFileSync(join(configDir, "AGENTS.md"), "utf8")).toContain(
      "tail -n 20 diagnostics.log",
    );
    expect(writeAgentGuide(configDir)).toBe(false);
  });

  test("becomes a git repo with a gitignore for generated files", () => {
    const status = ensureConfigRepo(configDir, bunCommandRunner);
    if (status === "unavailable") return;
    expect(status).toBe("created");
    expect(existsSync(join(configDir, ".git"))).toBe(true);
    const ignore = readFileSync(join(configDir, ".gitignore"), "utf8");
    expect(ignore).toContain("diagnostics.log");
    expect(ignore).toContain("pane-ade.local.json");
    expect(ensureConfigRepo(configDir, bunCommandRunner)).toBe("exists");
  });

  test("a fake runner creates the repo without git, and records the command", () => {
    const calls: { command: string; args: readonly string[]; cwd?: string }[] = [];
    const runner: CommandRunner = {
      run(command, args, options) {
        calls.push({ command, args, ...(options?.cwd ? { cwd: options.cwd } : {}) });
        return { stdout: "", stderr: "", exitCode: 0 };
      },
      spawn() {
        throw new Error("the config folder never spawns a long-lived process");
      },
    };
    expect(ensureConfigRepo(configDir, runner)).toBe("created");
    expect(calls).toEqual([{ command: "git", args: ["init", "-q"], cwd: configDir }]);
    expect(readFileSync(join(configDir, ".gitignore"), "utf8")).toContain("diagnostics.log");
  });

  test("a missing or failing git reports unavailable and writes nothing", () => {
    const failing: CommandRunner = {
      run: () => ({ stdout: "", stderr: "git: command not found", exitCode: 127 }),
      spawn() {
        throw new Error("unused");
      },
    };
    expect(ensureConfigRepo(configDir, failing)).toBe("unavailable");
    expect(existsSync(join(configDir, ".gitignore"))).toBe(false);

    const missing: CommandRunner = {
      run() {
        throw new Error("ENOENT");
      },
      spawn() {
        throw new Error("unused");
      },
    };
    expect(ensureConfigRepo(configDir, missing)).toBe("unavailable");
    expect(existsSync(join(configDir, ".gitignore"))).toBe(false);
  });
});

describe("ctl guide", () => {
  test("the agent guide carries it and the repo skill is the same text", () => {
    const skill = readFileSync(
      join(import.meta.dir, "../../../../.agents/skills/pane-ade-ctl/SKILL.md"),
      "utf8",
    );
    expect(skill.endsWith(ctlGuide())).toBe(true);
    writeAgentGuide(configDir);
    expect(readFileSync(join(configDir, "AGENTS.md"), "utf8")).toContain(ctlGuide());
  });
});
