import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BUILTIN_CATALOG } from "@pane-ade/composition";
import { createHostLookup } from "@pane-ade/host";
import { scaffoldPane } from "@pane-ade/loader";
import { serviceKey } from "@pane-ade/sdk";
import { createWorkspaceLookup } from "@pane-ade/workspace";
import { builtinContractEntries, loadPanes, type PanePackageRuntime } from "./panes.ts";

let dir: string;
let runtime: PanePackageRuntime | null = null;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pane-ade-server-panes-"));
});

afterEach(async () => {
  await runtime?.dispose();
  runtime = null;
  rmSync(dir, { recursive: true, force: true });
});

function writeConfig(panes: unknown): string {
  const path = join(dir, "config.json");
  writeFileSync(path, JSON.stringify({ userPanes: panes }));
  return path;
}

describe("loadPanes", () => {
  test("a selected slot pane replaces the built-in in both catalogs", async () => {
    scaffoldPane({ configDir: dir, id: "my-explorer", slot: "explorer" });
    const before = BUILTIN_CATALOG.panes.explorer;
    runtime = await loadPanes({ path: writeConfig({ slots: { explorer: "my-explorer" } }) });
    expect(runtime.composition.catalog.panes.explorer).not.toBe(before);
    const ids = runtime.composition.server.manifests().map((manifest) => manifest.id);
    expect(ids).toContain("my-explorer");
    expect(ids).not.toContain("explorer");
  });

  test("without a selection the built-in stays", async () => {
    scaffoldPane({ configDir: dir, id: "my-explorer", slot: "explorer" });
    runtime = await loadPanes({ path: writeConfig({}) });
    const ids = runtime.composition.server.manifests().map((manifest) => manifest.id);
    expect(ids).toContain("explorer");
    expect(ids).not.toContain("my-explorer");
  });

  test("a pane whose pane type collides with a built-in is dropped, not fatal", async () => {
    scaffoldPane({ configDir: dir, id: "terminal-clone" });
    writeFileSync(
      join(dir, "user-panes/terminal-clone/src/shared/index.ts"),
      `import { CONTRACT_VERSION, emptyPaneDefinition } from "@pane-ade/sdk";
export const manifest = {
  id: "terminal-clone", version: "0.1.0", contract: CONTRACT_VERSION,
  panes: { terminal: emptyPaneDefinition("terminal") }, commands: [],
};
`,
    );
    runtime = await loadPanes({ path: writeConfig({}) });
    expect(runtime.host.panes()).toHaveLength(0);
    expect(
      (runtime.problems.all().get("terminal-clone") ?? []).some((message) =>
        message.includes("duplicate pane definition"),
      ),
    ).toBe(true);
    expect(runtime.composition.server.manifests().map((manifest) => manifest.id)).toContain(
      "terminal",
    );
  });

  test("safe mode loads nothing even when selected", async () => {
    scaffoldPane({ configDir: dir, id: "my-explorer", slot: "explorer" });
    runtime = await loadPanes({
      path: writeConfig({ slots: { explorer: "my-explorer" } }),
      safeMode: true,
    });
    expect(runtime.host.panes()).toHaveLength(0);
    expect(runtime.composition.server.manifests().map((manifest) => manifest.id)).toContain(
      "explorer",
    );
  });

  test("two loads in one process keep independent catalogs and server manifests", async () => {
    scaffoldPane({ configDir: dir, id: "my-explorer", slot: "explorer" });
    const replaced = await loadPanes({
      path: writeConfig({ slots: { explorer: "my-explorer" } }),
    });
    runtime = await loadPanes({ path: writeConfig({}) });
    try {
      expect(replaced.composition.catalog.panes.explorer).not.toBe(
        runtime.composition.catalog.panes.explorer,
      );
      const replacedIds = replaced.composition.server.manifests().map((manifest) => manifest.id);
      const builtinIds = runtime.composition.server.manifests().map((manifest) => manifest.id);
      expect(replacedIds).toContain("my-explorer");
      expect(replacedIds).not.toContain("explorer");
      expect(builtinIds).toContain("explorer");
      expect(builtinIds).not.toContain("my-explorer");
    } finally {
      await replaced.dispose();
    }
  });

  test.skipIf(process.platform === "win32")(
    "the workspace bridge resolves from the workspace root and follows paths outside it",
    async () => {
      const root = join(dir, "ws");
      const outside = join(dir, "outside");
      mkdirSync(root, { recursive: true });
      mkdirSync(outside, { recursive: true });
      symlinkSync(outside, join(root, "link"));
      scaffoldPane({ configDir: dir, id: "notes" });
      writeFileSync(
        join(dir, "user-panes/notes/src/server/index.ts"),
        `import { defineServerPane } from "@pane-ade/sdk/server";
export default defineServerPane({
  methods: { resolve: (params, ctx) => ctx.workspaces.resolve("w", (params as { path: string }).path) },
});
`,
      );
      runtime = await loadPanes({ path: writeConfig({}) });
      const workspace = {
        id: "w",
        name: "ws",
        host: "local",
        icon: "folder-open",
        path: root,
        createdAt: 1,
        updatedAt: 1,
      };
      runtime.bindWorkspaces(
        createWorkspaceLookup(
          {
            list: async () => [workspace],
            get: async (id) => (id === "w" ? workspace : null),
            getActiveId: async () => "w",
          },
          createHostLookup(),
        ),
        ":memory:",
      );
      const server = runtime.host.pane("notes")?.server;
      const real = realpathSync(root);
      expect(await server?.call("resolve", { path: "a/b.txt" })).toBe(join(real, "a/b.txt"));
      const realOutside = realpathSync(outside);
      expect(await server?.call("resolve", { path: "../outside" })).toBe(realOutside);
      expect(await server?.call("resolve", { path: "link/secret" })).toBe(
        join(realOutside, "secret"),
      );
    },
  );

  test("a pane keeps its own tables in its database and reads the system database without writing it", async () => {
    const systemFile = join(dir, "system.db");
    const system = new Database(systemFile);
    system.run("create table panes (id text)");
    system.run("insert into panes values ('p1')");
    system.close();
    scaffoldPane({ configDir: dir, id: "notes" });
    writeFileSync(
      join(dir, "user-panes/notes/src/server/index.ts"),
      `import { defineServerPane } from "@pane-ade/sdk/server";
export default defineServerPane({
  methods: {
    add: async (params, ctx) => {
      const db = await ctx.openDatabase({
        "0001_note": { up: (trx) => trx.schema.createTable("note").addColumn("text", "text").execute() },
      });
      await db.insertInto("note").values({ text: params.text }).execute();
      return db.selectFrom("note").selectAll().execute();
    },
    systemPanes: async (_params, ctx) => {
      const system = await ctx.openSystemDatabase();
      const rows = await system.selectFrom("panes").selectAll().execute();
      const write = await system.insertInto("panes").values({ id: "x" }).execute().then(() => "wrote", (e) => String(e));
      return { rows, write };
    },
  },
});
`,
    );
    runtime = await loadPanes({ path: writeConfig({}) });
    runtime.bindWorkspaces(
      createWorkspaceLookup(
        { list: async () => [], get: async () => null, getActiveId: async () => null },
        createHostLookup(),
      ),
      systemFile,
    );
    const server = runtime.host.pane("notes")?.server;
    expect(await server?.call("add", { text: "one" })).toEqual([{ text: "one" }]);
    expect(await server?.call("add", { text: "two" })).toEqual([{ text: "one" }, { text: "two" }]);
    const result = await server?.call("systemPanes", {});
    expect(result).toMatchObject({ rows: [{ id: "p1" }] });
    expect(String((result as { write: string }).write)).toMatch(/readonly/i);
    expect(existsSync(join(dir, "data/notes/pane.db"))).toBe(true);
  });
});

describe("PanePackageRuntime.reload", () => {
  const sent: unknown[][] = [];
  const notify = (method: string, params: unknown) => sent.push([method, params]);

  test("reloads the named pane and announces it", async () => {
    scaffoldPane({ configDir: dir, id: "notes" });
    runtime = await loadPanes({ path: writeConfig({}) });
    expect(await runtime.reload("notes", notify)).toEqual([]);
    expect(sent).toEqual([["panes.changed", { id: "notes" }]]);
  });

  test("an unknown id is refused and names the loaded ones", async () => {
    scaffoldPane({ configDir: dir, id: "notes" });
    runtime = await loadPanes({ path: writeConfig({}) });
    await expect(runtime.reload("nope", notify)).rejects.toThrow(
      'no user pane "nope"; loaded: notes',
    );
  });
});

describe("builtinContractEntries", () => {
  const keys = new Map([
    ["terminal", serviceKey("terminal")],
    ["no-such-contract", serviceKey("no-such-contract")],
  ]);

  test("takes a compiled program's written file, else the repo's contract, else none", () => {
    const written = { terminal: "/config/node_modules/@pane-ade/contract-sources/terminal.ts" };
    expect(builtinContractEntries(keys, "/config", written)).toEqual(written);
    const fromRepo = builtinContractEntries(keys, "/config", {});
    expect(fromRepo.terminal).toMatch(/contracts[\\/]src[\\/]terminal\.ts$/);
    expect("no-such-contract" in fromRepo).toBe(false);
  });
});
