import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bunCommandRunner } from "@pane-ade/sdk/server";
import { loadUserPanes, type UserPaneHost } from "./load.ts";
import { captureLog } from "./test-support.ts";

const EXAMPLE = join(import.meta.dir, "../../../../docs/examples/user-panes/file-tree");

let configDir: string;
let workspace: string;
let host: UserPaneHost | null = null;

beforeEach(() => {
  configDir = mkdtempSync(join(tmpdir(), "pane-ade-example-"));
  workspace = realpathSync(mkdtempSync(join(tmpdir(), "pane-ade-example-ws-")));
  cpSync(EXAMPLE, join(configDir, "user-panes", "file-tree"), { recursive: true });
  mkdirSync(join(workspace, "src"));
  writeFileSync(join(workspace, "src", "a.ts"), "export {};\n");
  writeFileSync(join(workspace, "z.txt"), "z");
  writeFileSync(join(workspace, "b.txt"), "b");
  writeFileSync(join(workspace, ".hidden"), "h");
  mkdirSync(join(workspace, ".git"));
});

afterEach(async () => {
  await host?.dispose();
  host = null;
  rmSync(configDir, { recursive: true, force: true });
  rmSync(workspace, { recursive: true, force: true });
});

async function load() {
  const logged = captureLog();
  host = await loadUserPanes({
    configDir,
    builtinIds: ["explorer"],
    selection: { slots: { explorer: "file-tree" }, disabled: [] },
    safeMode: false,
    now: Date.now,
    env: process.env,
    runner: bunCommandRunner,
    bridge: async () => ({
      listWorkspaces: async () => [
        {
          id: "w",
          name: "ws",
          host: "local",
          icon: "folder-open",
          path: workspace,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      resolveInWorkspace: async (_id, path) => join(workspace, path),
      systemDatabasePath: async () => ":memory:",
    }),
  });
  return { host, logged };
}

describe("the file-tree example pane", () => {
  test("loads in place of the built-in explorer, with the built-in's pane and commands", async () => {
    const { host: loaded, logged } = await load();
    const pane = loaded.pane("file-tree");
    expect(logged.entries().filter((entry) => entry.level === "error")).toEqual([]);
    expect(pane?.descriptor.slot).toBe("explorer");
    expect(pane?.descriptor.capabilities).toEqual(["fs.read", "fs.watch"]);
    expect(Object.keys(pane?.manifest.panes ?? {})).toEqual(["explorer"]);
    expect((pane?.manifest.commands ?? []).map((command) => command.id)).toEqual([
      "pane.newExplorer",
      "explorer.open",
    ]);
    expect((await pane?.clientCode())?.ok).toBe(true);
  });

  test("lists directories first, hides dotfiles and .git, reveals dotfiles on request", async () => {
    const { host: loaded } = await load();
    const server = loaded.pane("file-tree")?.server;
    const names = async (showHidden: boolean) => {
      const entries = (await server?.call("list", { workspaceId: "w", path: "", showHidden })) as {
        name: string;
      }[];
      return entries.map((entry) => entry.name);
    };
    expect(await names(false)).toEqual(["src", "b.txt", "z.txt"]);
    expect(await names(true)).toEqual(["src", ".hidden", "b.txt", "z.txt"]);
  });

  test("a listed file carries an absolute path the editor can open", async () => {
    const { host: loaded } = await load();
    const server = loaded.pane("file-tree")?.server;
    const entries = (await server?.call("list", { workspaceId: "w", path: "src" })) as {
      name: string;
      path: string;
      kind: string;
    }[];
    expect(entries).toEqual([{ name: "a.ts", path: join(workspace, "src", "a.ts"), kind: "file" }]);
  });

  test("pushes file-tree.changed when a watched directory changes", async () => {
    const { host: loaded } = await load();
    const server = loaded.pane("file-tree")?.server;
    const published = new Promise<[string, unknown]>((resolve) => {
      server?.onPublish((method, params) => resolve([method, params]));
    });
    await server?.call("watch", { paneId: "p1", workspaceId: "w", path: "" });
    writeFileSync(join(workspace, "new.txt"), "x");
    expect(await published).toEqual(["file-tree.changed", { workspaceId: "w", path: "" }]);
  }, 15_000);
});
