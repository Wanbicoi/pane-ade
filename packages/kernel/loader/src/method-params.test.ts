import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PaneAdeError } from "@pane-ade/core";
import { bunCommandRunner } from "@pane-ade/sdk/server";
import { loadUserPanes, type UserPaneHost } from "./load.ts";
import { captureLog } from "./test-support.ts";

let configDir: string;
let host: UserPaneHost | undefined;

beforeEach(() => {
  configDir = mkdtempSync(join(tmpdir(), "pane-ade-method-"));
  const folder = join(configDir, "user-panes", "typed");
  mkdirSync(join(folder, "src", "server"), { recursive: true });
  mkdirSync(join(folder, "src", "shared"), { recursive: true });
  writeFileSync(
    join(folder, "src", "shared", "index.ts"),
    `import { CONTRACT_VERSION } from "@pane-ade/sdk";\nexport const manifest = { id: "typed", version: "0.1.0", contract: CONTRACT_VERSION };\n`,
  );
  writeFileSync(
    join(folder, "package.json"),
    JSON.stringify({
      name: "typed",
      version: "0.1.0",
      type: "module",
      "pane-ade": {
        id: "typed",
        contract: "1.0",
        themes: [{ name: "rose-pine", css: "./typed.css", scheme: "dark" }],
      },
    }),
  );
  writeFileSync(join(folder, "typed.css"), "");
  writeFileSync(
    join(folder, "src", "shared", "methods.ts"),
    `import { z } from "@pane-ade/sdk/server";
export const methods = { double: { params: z.object({ n: z.number() }), result: z.number() } };
`,
  );
  writeFileSync(
    join(folder, "src", "server", "index.ts"),
    `import { defineServerPane, method, z } from "@pane-ade/sdk/server";
export default defineServerPane({
  methods: {
    double: method(z.object({ n: z.number() }), ({ n }) => n * 2),
    boom: () => { throw new Error("secret"); },
  },
});
`,
  );
});

afterEach(async () => {
  await host?.dispose();
  host = undefined;
  rmSync(configDir, { recursive: true, force: true });
});

async function load() {
  captureLog();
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
  const server = host.pane("typed")?.server;
  if (!server) throw new Error("the pane did not load");
  return server;
}

test("a method with a schema answers a call that matches it", async () => {
  const server = await load();
  expect(await server.call("double", { n: 4 })).toBe(8);
});

test("a call that breaks the schema reaches the kernel as an expected failure", async () => {
  const server = await load();
  const failure = await server.call("double", { n: "four" }).catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(PaneAdeError);
  expect((failure as PaneAdeError).message).toStartWith("invalid params: n: ");
});

test("the loader reads the declared schemas from src/shared/methods.ts", async () => {
  await load();
  expect(Object.keys(host?.pane("typed")?.methodSchemas() ?? {})).toEqual(["double"]);
});

test("any other throw stays an unexpected error", async () => {
  const server = await load();
  const failure = await server.call("boom", {}).catch((error: unknown) => error);
  expect(failure).not.toBeInstanceOf(PaneAdeError);
});
