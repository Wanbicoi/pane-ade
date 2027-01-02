import { describe, expect, test } from "bun:test";
import { serviceKey } from "@pane-ade/sdk";
import { ServiceRegistry } from "@pane-ade/sdk/server";
import { createCatalog } from "../shared/catalog.ts";
import type { AppRouterDeps } from "./deps.ts";
import { SERVER_MANIFESTS } from "./registry.generated.ts";
import { createAppRouter } from "./router.ts";

function registry(): ServiceRegistry {
  const services = new ServiceRegistry();
  const provide = (id: string, implementation: object) =>
    services.provide(serviceKey<object>(id), implementation);
  provide("terminal", { list: () => [], write: () => {}, resize: () => {}, kill: () => {} });
  provide("agents", { list: async () => [] });
  provide("acp", { snapshot: async () => null });
  provide("search", {
    search: async () => [],
    searchText: async () => ({ matches: [], partial: false }),
  });
  provide("explorer.watch", {});
  provide("git", {});
  return services;
}

function deps(): AppRouterDeps {
  return {
    fileWatcher: { setPane: async () => {} },
    setColorScheme: async () => {},
    registry: registry(),
    layout: {
      listPanes: async () => [],
      applyMobileAction: async () => {},
      getPane: async () => null,
    },
    surfaces: { get: async () => null },
    views: { set: () => {} },
    workspaces: {
      list: async () => [],
      listDirs: async () => [],
      get: async () => null,
      getActiveId: async () => null,
      recent: async () => [],
      setIcon: async () => {
        throw new Error("not stubbed");
      },
      rename: async () => {
        throw new Error("not stubbed");
      },
    },
    config: {
      port: 0,
      host: "127.0.0.1",
      allowedOrigins: [],
      accessToken: "",
      database: ":memory:",
      keymap: { leader: "ctrl+space", timeoutMs: 500, bindings: {} },
      sections: {},
      configDir: "/",
      configPath: null,
    },
    composition: { catalog: createCatalog() },
    paneReport: () => [],
    callUserPane: async () => null,
    reloadUserPane: async () => [],
    doctorFacts: async () => ({
      build: null,
      changelog: [],
      config: {
        checkedAt: "2026-11-22T00:00:00.000Z",
        error: null,
        localPath: "/x",
        localExists: false,
      },
      database: { bytes: null, error: null },
      configFiles: [],
      themes: [],
      logFile: "/x/diagnostics.log",
    }),
    safeMode: false,
    upgradedFrom: null,
    broadcast: () => undefined,
    app: {} as AppRouterDeps["app"],
  };
}

// @unit composition.trpc-router-namespaces Pane fragments keep their own top-level key
// Fragments expose procedures such as `list` at their root, so the
// merge has to namespace them; two un-namespaced fragments would throw
// `Duplicate key` when the server builds the router.
describe("createAppRouter", () => {
  test("namespaces every pane fragment", () => {
    const paths = Object.keys(createAppRouter(deps())._def.procedures);
    const namespaces = new Set(paths.map((path) => path.split(".")[0] ?? ""));
    const kernelNamespaces = new Set([
      "pane",
      "dock",
      "float",
      "layout",
      "surface",
      "mobile",
      "workspace",
      "catalog",
      "server",
      "doctor",
      "userPane",
      "search",
      "file",
      "ui",
      "eval",
    ]);
    const paneNamespaces = SERVER_MANIFESTS.filter((manifest) => manifest.router).map(
      (manifest) => manifest.id,
    );

    expect(paneNamespaces.filter((id) => !namespaces.has(id))).toEqual([]);
    // NOTE: A fragment merged without a namespace would leave a bare procedure name.
    expect(paths.filter((path) => !path.includes("."))).toEqual([]);
    // NOTE: A namespace nobody declared means a fragment escaped the manifest merge.
    expect(
      [...namespaces].filter(
        (namespace) => !kernelNamespaces.has(namespace) && !paneNamespaces.includes(namespace),
      ),
    ).toEqual([]);
  });
});

// @unit composition.trpc-catalog-procedures Agents discover procedures and the catalog from the router
describe("catalog router", () => {
  test("lists every procedure with its type and input schema", async () => {
    const caller = createAppRouter(deps()).createCaller({});
    const procedures = await caller.catalog.procedures();
    const create = procedures.find((entry) => entry.path === "pane.create");
    expect(create?.type).toBe("mutation");
    expect(create?.input).toMatchObject({ type: "object", required: ["type"] });
    // NOTE: The banner would repeat on every entry of a listing an agent reads whole.
    expect(create?.input).not.toHaveProperty("$schema");
    expect(procedures.find((entry) => entry.path === "pane.list")?.type).toBe("query");
    expect(procedures.some((entry) => entry.path === "catalog.procedures")).toBe(true);
    expect(procedures.map((entry) => entry.path)).toEqual(
      procedures.map((entry) => entry.path).sort((a, b) => a.localeCompare(b)),
    );
  });

  test("every procedure describes itself, so a caller of ctl never has to guess", async () => {
    const caller = createAppRouter(deps()).createCaller({});
    const procedures = await caller.catalog.procedures();
    const undescribed = procedures.filter((entry) => !entry.description).map((entry) => entry.path);
    expect(undescribed).toEqual([]);
  });

  test("reports pane types with their config schema, commands and pane packages", async () => {
    const panes = [
      {
        id: "mine",
        source: "user" as const,
        slot: null,
        loaded: false,
        replacedBy: null,
        errors: ["skipped: bad manifest"],
      },
    ];
    const caller = createAppRouter({ ...deps(), paneReport: () => panes }).createCaller({});
    const result = await caller.catalog.get();
    const terminal = result.panes.find((pane) => pane.type === "terminal");
    expect(terminal?.configSchema).toMatchObject({ type: "object" });
    expect(result.commands.length).toBeGreaterThan(0);
    expect(result.panePackages).toEqual(panes);
  });
});

describe("server.info", () => {
  test("reports the config and database the server resolved", async () => {
    const caller = createAppRouter({
      ...deps(),
      config: {
        ...deps().config,
        configPath: "/home/me/.config/pane-ade/config.json",
        configDir: "/home/me/.config/pane-ade",
        database: "/home/me/.local/state/pane-ade/pane-ade.db",
        port: 4780,
      },
    }).createCaller({});
    const info = await caller.server.info();
    expect(info).toMatchObject({
      configPath: "/home/me/.config/pane-ade/config.json",
      configDir: "/home/me/.config/pane-ade",
      databasePath: "/home/me/.local/state/pane-ade/pane-ade.db",
      host: "127.0.0.1",
      port: 4780,
      pid: process.pid,
      safeMode: false,
      upgradedFrom: null,
    });
    expect(Number.isNaN(Date.parse(info.startedAt))).toBe(false);
  });

  test("reports safe mode when the server started without user panes", async () => {
    const info = await createAppRouter({ ...deps(), safeMode: true })
      .createCaller({})
      .server.info();
    expect(info.safeMode).toBe(true);
  });

  test("says which version an upgrade replaced", async () => {
    const info = await createAppRouter({ ...deps(), upgradedFrom: "0.1.0-beta.1" })
      .createCaller({})
      .server.info();
    expect(info.upgradedFrom).toBe("0.1.0-beta.1");
  });

  test("returns a null config path when the server runs on defaults", async () => {
    const info = await createAppRouter(deps()).createCaller({}).server.info();
    expect(info.configPath).toBeNull();
  });
});

// @unit composition.trpc-doctor-report-test The doctor report joins the server's settings, its panes and the process facts
describe("doctor.report", () => {
  const report = () => createAppRouter(deps()).createCaller({}).doctor.report();

  test("carries the app version", async () => {
    expect((await report()).version).toMatch(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/);
  });

  test("carries the settings the server resolved, as server.info does", async () => {
    const caller = createAppRouter(deps()).createCaller({});
    expect((await caller.doctor.report()).server).toEqual({
      ...(await caller.server.info()),
      startedAt: (await caller.doctor.report()).server.startedAt,
    });
  });

  test("carries every pane the running server knows", async () => {
    const panes = [
      {
        id: "mine",
        source: "user" as const,
        slot: null,
        loaded: false,
        replacedBy: null,
        errors: ["bad"],
      },
    ];
    const caller = createAppRouter({ ...deps(), paneReport: () => panes }).createCaller({});
    expect((await caller.doctor.report()).panes).toEqual(panes);
  });

  test("carries the facts the process supplies", async () => {
    const build = { describe: "v0.2.0-3-gabc1234", commit: "abc1234", dirty: false };
    const caller = createAppRouter({
      ...deps(),
      doctorFacts: async () => ({ ...(await deps().doctorFacts()), build }),
    }).createCaller({});
    expect((await caller.doctor.report()).build).toEqual(build);
  });
});

describe("ui.setColorScheme", () => {
  test("hands the chosen mode to the server", async () => {
    const chosen: string[] = [];
    const router = createAppRouter({
      ...deps(),
      setColorScheme: async (mode) => void chosen.push(mode),
    });
    await router.createCaller({}).ui.setColorScheme({ mode: "dark" });
    expect(chosen).toEqual(["dark"]);
  });

  test("rejects a mode that is not light, dark or system", async () => {
    const caller = createAppRouter(deps()).createCaller({});
    // rules: TS-04 exception — the test sends a value the types forbid on purpose.
    await expect(caller.ui.setColorScheme({ mode: "auto" } as never)).rejects.toThrow();
  });
});

// @unit composition.trpc-user-pane-invoke-test userPane.invoke hands a method to the user pane that owns the pane's type
describe("userPane.invoke", () => {
  const todoPane = { id: "p_1", type: "todo" };
  const withCall = (callUserPane: AppRouterDeps["callUserPane"]) => {
    const base = deps();
    return createAppRouter({
      ...base,
      layout: { ...base.layout, getPane: async (id) => (id === todoPane.id ? todoPane : null) },
      callUserPane,
    } as AppRouterDeps).createCaller({});
  };

  test("passes the pane's type, the method and the params, and wraps the result", async () => {
    const calls: unknown[][] = [];
    const caller = withCall(async (...args) => {
      calls.push(args);
      return [{ id: "a", title: "x", completedAt: null }];
    });
    const reply = await caller.userPane.invoke({ paneId: "p_1", method: "list" });
    expect(reply).toEqual({ result: [{ id: "a", title: "x", completedAt: null }] });
    expect(calls).toEqual([["todo", "list", undefined]]);
  });

  test("refuses a pane that is not open", async () => {
    const caller = withCall(async () => null);
    await expect(caller.userPane.invoke({ paneId: "p_9", method: "list" })).rejects.toThrow(
      "no pane p_9",
    );
  });
});

// @unit composition.trpc-user-pane-reload-test userPane.reload reloads the named user pane and returns its problems
describe("userPane.reload", () => {
  test("passes the user pane's id and returns the problems", async () => {
    const ids: string[] = [];
    const caller = createAppRouter({
      ...deps(),
      reloadUserPane: async (id) => {
        ids.push(id);
        return ["client build failed"];
      },
    } as AppRouterDeps).createCaller({});
    expect(await caller.userPane.reload({ id: "todo" })).toEqual({
      problems: ["client build failed"],
    });
    expect(ids).toEqual(["todo"]);
  });
});
