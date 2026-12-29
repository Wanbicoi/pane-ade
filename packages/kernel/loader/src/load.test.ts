import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONTRACT_VERSION } from "@pane-ade/sdk";
import { bunCommandRunner } from "@pane-ade/sdk/server";
import { normalize } from "pathe";
import { discoverPanes } from "./discover.ts";
import { directoryLinkType } from "./links.ts";
import { classifyPanes, loadUserPanes, type UserPaneHost } from "./load.ts";
import type { PaneBridge } from "./supervisor.ts";
import { captureLog, until } from "./test-support.ts";

let configDir: string;
let host: UserPaneHost | null = null;

const bridge: PaneBridge = {
  listWorkspaces: async () => [
    {
      id: "w1",
      name: "one",
      host: "local",
      icon: "folder-open",
      path: "/tmp/one",
      createdAt: 1,
      updatedAt: 1,
    },
  ],
  resolveInWorkspace: async (_id, relative) => `/tmp/one/${relative}`,
  systemDatabasePath: async () => ":memory:",
};

beforeEach(() => {
  configDir = mkdtempSync(join(tmpdir(), "pane-ade-loader-"));
});

afterEach(async () => {
  await host?.dispose();
  host = null;
  rmSync(configDir, { recursive: true, force: true });
});

interface FixtureOptions {
  id?: string;
  slot?: string;
  contract?: string;
  server?: string;
  client?: string;
  withServer?: boolean;
  withClient?: boolean;
}

function writePane(name: string, options: FixtureOptions = {}): string {
  const id = options.id ?? name;
  const dir = join(configDir, "user-panes", name);
  mkdirSync(join(dir, "src", "shared"), { recursive: true });
  mkdirSync(join(dir, "src", "server"), { recursive: true });
  mkdirSync(join(dir, "src", "client"), { recursive: true });
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      name: `pane-ade-pane-${id}`,
      version: "1.2.3",
      "pane-ade": {
        id,
        contract: options.contract ?? `${CONTRACT_VERSION.major}.${CONTRACT_VERSION.minor}`,
        themes: [{ name: "T", css: "./t.css", scheme: "dark" }],
        ...(options.slot ? { slot: options.slot } : {}),
      },
    }),
  );
  writeFileSync(
    join(dir, "src/shared/index.ts"),
    `import { CONTRACT_VERSION, emptyPaneDefinition } from "@pane-ade/sdk";
export const manifest = {
  id: ${JSON.stringify(id)},
  version: "1.2.3",
  contract: CONTRACT_VERSION,
  panes: { ${JSON.stringify(id)}: emptyPaneDefinition(${JSON.stringify(id)}) },
  commands: [],
};
`,
  );
  if (options.withServer !== false) {
    writeFileSync(
      join(dir, "src/server/index.ts"),
      options.server ??
        `import { defineServerPane } from "@pane-ade/sdk/server";
export default defineServerPane({
  methods: {
    echo: (params) => params,
    workspaces: async (_params, ctx) => ctx.workspaces.list(),
    resolve: async (params, ctx) => ctx.workspaces.resolve("w1", (params as { path: string }).path),
    publish: (params, ctx) => { ctx.publish("test.pushed", params); return true; },
    noisy: () => { console.log("stray log line"); return "ok"; },
    crash: () => { setTimeout(() => process.exit(3), 5); return "bye"; },
    pid: () => process.pid,
  },
  http: (request) => ({ status: 201, headers: { "x-seen": request.path }, body: request.query.q ?? "" }),
});
`,
    );
  }
  if (options.withClient !== false) {
    writeFileSync(
      join(dir, "src/client/index.tsx"),
      options.client ??
        `import { workbench } from "@pane-ade/ui";
export const marker = "client-${id}";
export default { id: ${JSON.stringify(id)}, run: () => workbench.open({ target: { kind: "pane", type: ${JSON.stringify(id)} } }) };
`,
    );
  }
  return dir;
}

function load(
  options: { slots?: Record<string, string>; disabled?: string[]; safeMode?: boolean } = {},
) {
  const logged = captureLog();
  return loadUserPanes({
    configDir,
    builtinIds: ["explorer", "terminal"],
    selection: { slots: options.slots ?? {}, disabled: options.disabled ?? [] },
    safeMode: options.safeMode ?? false,
    bridge: async () => bridge,
    now: Date.now,
    env: process.env,
    runner: bunCommandRunner,
  }).then((loaded) => {
    host = loaded;
    return { loaded, logged };
  });
}

describe("discover and classify", () => {
  test("reads the pane-ade field, applying entry defaults", () => {
    writePane("notes");
    const found = discoverPanes(configDir);
    expect(found).toHaveLength(1);
    expect(found[0]?.id).toBe("notes");
    expect(normalize(found[0]?.server ?? "")).toEndWith("src/server/index.ts");
    expect(normalize(found[0]?.client ?? "")).toEndWith("src/client/index.tsx");
  });

  test("discovers a pane folder that is a symlink to a folder elsewhere", () => {
    const real = writePane("notes");
    const elsewhere = join(configDir, "elsewhere", "notes");
    mkdirSync(join(configDir, "elsewhere"), { recursive: true });
    renameSync(real, elsewhere);
    symlinkSync(elsewhere, real, directoryLinkType(process.platform));
    const found = discoverPanes(configDir);
    expect(found.map((pane) => pane.id)).toEqual(["notes"]);
    expect(found[0]?.dir).toBe(real);
  });

  test("skips a symlink that does not resolve to a folder", () => {
    mkdirSync(join(configDir, "user-panes"), { recursive: true });
    symlinkSync(
      join(configDir, "gone"),
      join(configDir, "user-panes", "dangling"),
      directoryLinkType(process.platform),
    );
    const logged = captureLog();
    expect(discoverPanes(configDir)).toHaveLength(0);
    expect(logged.entries()).toHaveLength(0);
  });

  test("resolves each declared theme against the pane folder", () => {
    writePane("notes");
    const found = discoverPanes(configDir);
    expect(found[0]?.themes).toEqual([
      { name: "T", css: join(configDir, "user-panes", "notes", "t.css"), scheme: "dark" },
    ]);
  });

  test("skips a pane whose css file is missing and says why", () => {
    writePane("bare");
    const file = join(configDir, "user-panes", "bare", "package.json");
    writeFileSync(
      file,
      JSON.stringify({
        name: "bare",
        "pane-ade": {
          id: "bare",
          contract: `${CONTRACT_VERSION.major}.${CONTRACT_VERSION.minor}`,
          css: "./gone.css",
        },
      }),
    );
    const logged = captureLog();
    expect(discoverPanes(configDir)).toHaveLength(0);
    expect(logged.entries()[0]?.message).toContain("css not found: ./gone.css");
  });

  test("resolves a pane's own css, which every theme takes", () => {
    writePane("styled");
    const dir = join(configDir, "user-panes", "styled");
    writeFileSync(join(dir, "styled.css"), "");
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        name: "styled",
        "pane-ade": {
          id: "styled",
          contract: `${CONTRACT_VERSION.major}.${CONTRACT_VERSION.minor}`,
          css: "./styled.css",
        },
      }),
    );
    const [pane] = discoverPanes(configDir);
    expect(pane?.css).toBe(join(dir, "styled.css"));
    expect(pane?.themes).toEqual([]);
  });

  test("skips a pane built for another major or a newer minor, and says who has to move", () => {
    const { major, minor } = CONTRACT_VERSION;
    const provides = `${major}.${minor}`;
    const ahead = `${major}.${minor + 1}`;
    writePane("older", { contract: "0.9" });
    writePane("newer", { contract: `${major + 1}.0` });
    writePane("ahead", { contract: ahead });
    const logged = captureLog();
    expect(discoverPanes(configDir)).toHaveLength(0);
    const messages = logged.entries().map((entry) => entry.message);
    expect(messages).toContain(
      `skipped: needs pane contract 0.9, this pane-ade provides ${provides}: update the pane to contract ${major}.x`,
    );
    expect(messages).toContain(
      `skipped: needs pane contract ${major + 1}.0, this pane-ade provides ${provides}: update pane-ade`,
    );
    expect(messages).toContain(
      `skipped: needs pane contract ${ahead}, this pane-ade provides ${provides}: update pane-ade`,
    );
  });

  test("a contract that is not major.minor, such as the old number, is a bad manifest", () => {
    const dir = writePane("bare", { contract: "3" });
    const logged = captureLog();
    expect(discoverPanes(configDir)).toHaveLength(0);
    expect(logged.entries()[0]?.message).toContain('must be "major.minor"');
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "bare", "pane-ade": { id: "bare", contract: 3 } }),
    );
    expect(discoverPanes(configDir)).toHaveLength(0);
    expect(logged.entries()[1]?.message).toContain('must be "major.minor"');
  });

  test("a folder without package.json is reported, not fatal", () => {
    mkdirSync(join(configDir, "user-panes", "empty"), { recursive: true });
    const logged = captureLog();
    expect(discoverPanes(configDir)).toHaveLength(0);
    expect(logged.entries()[0]?.message).toContain("package.json");
  });

  test("classification makes replacing a built-in an explicit choice", () => {
    writePane("fancy", { slot: "explorer" });
    writePane("explorer");
    writePane("extra");
    const found = discoverPanes(configDir);
    const states = (slots: Record<string, string>) =>
      Object.fromEntries(
        classifyPanes(found, ["explorer", "terminal"], { slots, disabled: [] }).map((entry) => [
          entry.descriptor.id,
          entry.state,
        ]),
      );
    expect(states({})).toEqual({ explorer: "invalid", extra: "selected", fancy: "unselected" });
    expect(states({ explorer: "fancy" }).fancy).toBe("selected");
  });
});

describe("loadUserPanes", () => {
  test("loads a selected pane and serves its server and client", async () => {
    writePane("fancy", { slot: "explorer" });
    const { loaded } = await load({ slots: { explorer: "fancy" } });
    const pane = loaded.pane("fancy");
    expect(pane?.manifest.id).toBe("fancy");
    expect(pane?.server?.status()).toBe("running");
    expect(await pane?.server?.call("echo", { a: [1, 2] })).toEqual({ a: [1, 2] });
    const client = await pane?.clientCode();
    expect(client?.ok).toBe(true);
    // NOTE: Host modules stay bare imports for the import map to resolve.
    expect(client?.ok && client.code).toContain('from "@pane-ade/ui"');
  });

  test("an unselected slot pane is not loaded", async () => {
    writePane("fancy", { slot: "explorer" });
    const { loaded } = await load();
    expect(loaded.panes()).toHaveLength(0);
  });

  test("a selection that points at nothing falls back with a warning", async () => {
    const { loaded, logged } = await load({ slots: { explorer: "ghost" } });
    expect(loaded.panes()).toHaveLength(0);
    expect(logged.entries().some((entry) => entry.message.includes("using the built-in"))).toBe(
      true,
    );
  });

  test("safe mode loads nothing", async () => {
    writePane("extra");
    const { loaded } = await load({ safeMode: true });
    expect(loaded.panes()).toHaveLength(0);
  });

  test("a disabled pane is skipped", async () => {
    writePane("extra");
    const { loaded } = await load({ disabled: ["extra"] });
    expect(loaded.panes()).toHaveLength(0);
  });

  test("a server that throws at import is rejected and the slot keeps the built-in", async () => {
    writePane("fancy", { slot: "explorer", server: `throw new Error("bad import");` });
    const { loaded, logged } = await load({ slots: { explorer: "fancy" } });
    expect(loaded.pane("fancy")).toBeUndefined();
    const message = logged
      .entries()
      .map((entry) => entry.message)
      .join("\n");
    expect(message).toContain("bad import");
    expect(message).toContain('built-in "explorer" stays');
  });

  test("a client that fails to build is rejected with the build error", async () => {
    writePane("fancy", { slot: "explorer", client: `import "./missing.ts";` });
    const { loaded, logged } = await load({ slots: { explorer: "fancy" } });
    expect(loaded.pane("fancy")).toBeUndefined();
    expect(logged.entries().some((entry) => entry.message.includes("client build failed"))).toBe(
      true,
    );
  });

  test("a manifest whose id disagrees with package.json is rejected", async () => {
    const dir = writePane("fancy", { slot: "explorer" });
    writeFileSync(
      join(dir, "src/shared/index.ts"),
      `export const manifest = { id: "other", version: "1", contract: { major: 1, minor: 0 } };`,
    );
    const { loaded, logged } = await load({ slots: { explorer: "fancy" } });
    expect(loaded.pane("fancy")).toBeUndefined();
    expect(logged.entries().some((entry) => entry.message.includes("does not match"))).toBe(true);
  });

  test("a manifest built for another contract is rejected with the versions", async () => {
    const dir = writePane("fancy", { slot: "explorer" });
    writeFileSync(
      join(dir, "src/shared/index.ts"),
      `export const manifest = { id: "fancy", version: "1", contract: { major: 1, minor: 0 } };`,
    );
    const { loaded, logged } = await load({ slots: { explorer: "fancy" } });
    expect(loaded.pane("fancy")).toBeUndefined();
    expect(
      logged
        .entries()
        .some((entry) =>
          entry.message.includes(
            `the manifest needs pane contract 1.0, this pane-ade provides ${CONTRACT_VERSION.major}.${CONTRACT_VERSION.minor}`,
          ),
        ),
    ).toBe(true);
  });

  test("the child asks the kernel for workspaces and resolved paths", async () => {
    writePane("extra");
    const { loaded } = await load();
    const server = loaded.pane("extra")?.server;
    expect(await server?.call("workspaces", null)).toEqual([
      {
        id: "w1",
        name: "one",
        host: "local",
        icon: "folder-open",
        path: "/tmp/one",
        createdAt: 1,
        updatedAt: 1,
      },
    ]);
    expect(await server?.call("resolve", { path: "a/b" })).toBe("/tmp/one/a/b");
  });

  test("publishes reach subscribers and stray console output does not break the protocol", async () => {
    writePane("extra");
    const { loaded } = await load();
    const server = loaded.pane("extra")?.server;
    const pushes: [string, unknown][] = [];
    server?.onPublish((method, params) => pushes.push([method, params]));
    expect(await server?.call("noisy", null)).toBe("ok");
    await server?.call("publish", { n: 1 });
    await until(() => pushes.length > 0, "the publish to reach the subscriber");
    expect(pushes).toEqual([["test.pushed", { n: 1 }]]);
  });

  test("raw HTTP is forwarded to the pane", async () => {
    writePane("extra");
    const { loaded } = await load();
    const reply = await loaded.pane("extra")?.server?.http({
      method: "GET",
      path: "/thing",
      query: { q: "hi" },
      headers: {},
      body: null,
    });
    expect(reply).toEqual({ status: 201, headers: { "x-seen": "/thing" }, body: "hi" });
  });

  test("a crashed pane restarts and keeps serving", async () => {
    writePane("extra");
    const { loaded } = await load();
    const server = loaded.pane("extra")?.server;
    const before = await server?.call("pid", null);
    await server?.call("crash", null);
    await until(
      async () =>
        server?.status() === "running" &&
        (await server.call("pid", null).catch(() => before)) !== before,
      "the crashed pane to restart",
    );
    expect(server?.status()).toBe("running");
  });

  test("dropping a pane disposes its process", async () => {
    writePane("extra");
    const { loaded } = await load();
    const server = loaded.pane("extra")?.server;
    await loaded.drop("extra", "test");
    expect(loaded.pane("extra")).toBeUndefined();
    expect(server?.status()).toBe("stopped");
  });
});
