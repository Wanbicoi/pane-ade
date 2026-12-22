import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bunCommandRunner, planServices, ServiceRegistry } from "@pane-ade/sdk/server";
import { loadUserPanes, NO_SELECTION, type UserPaneHost } from "./load.ts";
import { PROVIDER_UNAVAILABLE, RpcError, UNDECLARED_SERVICE } from "./rpc.ts";
import type { PaneBridge } from "./supervisor.ts";
import { until } from "./test-support.ts";

let configDir: string;
let host: UserPaneHost | null = null;

const bridge: PaneBridge = {
  listWorkspaces: async () => [],
  resolveInWorkspace: async (_id, relative) => relative,
  systemDatabasePath: async () => ":memory:",
};

beforeEach(() => {
  configDir = mkdtempSync(join(tmpdir(), "pane-ade-services-e2e-"));
});

afterEach(async () => {
  await host?.dispose();
  host = null;
  rmSync(configDir, { recursive: true, force: true });
});

const SHARED = (
  id: string,
  withContract: boolean,
) => `import { CONTRACT_VERSION, defineContract, emptyPaneDefinition } from "@pane-ade/sdk";
export const manifest = {
  id: ${JSON.stringify(id)}, version: "1.0.0", contract: CONTRACT_VERSION,
  panes: { ${JSON.stringify(id)}: emptyPaneDefinition(${JSON.stringify(id)}) },
  commands: [],
};
${
  withContract
    ? `const strings = (raw) => Array.isArray(raw) && raw.every((x) => typeof x === "string") ? { success: true, data: raw } : { success: false };
const string = (raw) => typeof raw === "string" ? { success: true, data: raw } : { success: false };
export const contract = defineContract({
  id: "greeter", version: { major: 1, minor: 0 },
  methods: { greet: { params: { safeParse: strings }, result: { safeParse: string } } },
  events: { greeted: { subscribe: "onGreeted", payload: { safeParse: string } } },
});
`
    : ""
}`;

function writePane(name: string, paneAde: Record<string, unknown>, shared: string, server: string) {
  const dir = join(configDir, "user-panes", name);
  mkdirSync(join(dir, "src", "shared"), { recursive: true });
  mkdirSync(join(dir, "src", "server"), { recursive: true });
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      name,
      version: "1.0.0",
      "pane-ade": {
        id: name,
        contract: "2.0",
        themes: [{ name: "T", css: "./t.css", scheme: "dark" }],
        ...paneAde,
      },
    }),
  );
  writeFileSync(join(dir, "src/shared/index.ts"), shared);
  writeFileSync(join(dir, "src/server/index.ts"), server);
}

const PROVIDER_SERVER = `import { serviceKey } from "@pane-ade/sdk";
import { defineServerPane, provideService } from "@pane-ade/sdk/server";
import { contract } from "../shared/index.ts";
const GREETER = serviceKey("greeter", { contract });
const handlers = new Set();
export default defineServerPane({
  methods: { pid: () => process.pid },
  services: () => [provideService(GREETER, {
    async greet(name) { for (const h of handlers) h(name); return "hello " + name; },
    onGreeted(handler) { handlers.add(handler); return () => handlers.delete(handler); },
  })],
});
`;

const CONSUMER_SERVER = `import { serviceKey } from "@pane-ade/sdk";
import { defineServerPane } from "@pane-ade/sdk/server";
const GREETER = serviceKey("greeter", { contract: {
  id: "greeter", version: { major: 1, minor: 0 },
  methods: { greet: { params: { safeParse: (r) => ({ success: true, data: r }) }, result: { safeParse: (r) => ({ success: true, data: r }) } } },
  events: { greeted: { subscribe: "onGreeted", payload: { safeParse: (r) => ({ success: true, data: r }) } } },
} });
const OTHER = serviceKey("other", { contract: { id: "other", version: { major: 1, minor: 0 }, methods: { x: { params: { safeParse: (r) => ({ success: true, data: r }) }, result: { safeParse: (r) => ({ success: true, data: r }) } } } } });
const seen = []; const resyncs = [];
export default defineServerPane({
  methods: {
    greet: (name, ctx) => ctx.services.get(GREETER).greet(name),
    undeclared: (_p, ctx) => ctx.services.get(OTHER).x(),
    watch: (_p, ctx) => { ctx.services.get(GREETER).onGreeted((n) => seen.push(n)); return true; },
    seen: () => seen,
    resyncs: () => resyncs,
  },
  activate: (ctx) => { ctx.onServiceResync((id) => resyncs.push(id)); },
});
`;

async function load() {
  writePane("provider", { provides: ["greeter"] }, SHARED("provider", true), PROVIDER_SERVER);
  writePane("consumer", { requires: ["greeter"] }, SHARED("consumer", false), CONSUMER_SERVER);
  const registry = new ServiceRegistry();
  host = await loadUserPanes({
    configDir,
    builtinIds: [],
    selection: NO_SELECTION,
    safeMode: false,
    now: Date.now,
    env: process.env,
    runner: bunCommandRunner,
    bridge: async () => bridge,
    services: async () => ({ endpoint: (id) => registry.endpoint(id) }),
  });
  const manifests = host.panes().map((pane) => pane.serverManifest());
  const plan = planServices(manifests);
  for (const id of plan.order) {
    const manifest = manifests.find((m) => m.id === id);
    await manifest?.services?.({
      db: null,
      section: () => undefined,
      provide: (key, implementation) => registry.provide(key, implementation),
      services: registry.scope(id, manifest ?? {}),
      onDispose: () => {},
    });
  }
  const consumer = host.pane("consumer")?.server;
  const provider = host.pane("provider")?.server;
  if (!consumer || !provider) throw new Error("fixtures did not load");
  return { consumer, provider, registry, plan };
}

describe("child-process services", () => {
  test("orders the provider before the consumer", async () => {
    const { plan } = await load();
    expect(plan.order.indexOf("provider")).toBeLessThan(plan.order.indexOf("consumer"));
    expect(plan.failed.size).toBe(0);
  }, 30_000);

  test("a child consumer calls a child provider through the kernel", async () => {
    const { consumer } = await load();
    expect(await consumer.call("greet", "ada")).toBe("hello ada");
  }, 30_000);

  test("a call to a service the caller did not declare is refused", async () => {
    const { consumer } = await load();
    const error = await consumer.call("undeclared", null).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RpcError);
    expect((error as RpcError).code).toBe(UNDECLARED_SERVICE);
  }, 30_000);

  test("events reach a child subscriber", async () => {
    const { consumer } = await load();
    const seen = async () => (await consumer.call("seen", null)) as string[];
    await consumer.call("watch", null);
    // NOTE: The subscription lands asynchronously; greet until the first event arrives.
    await until(async () => {
      await consumer.call("greet", "ada");
      return (await seen()).length > 0;
    }, "the subscriber to see an event");
    expect((await seen())[0]).toBe("ada");
  }, 30_000);

  test("a provider restart resyncs the subscriber", async () => {
    const { consumer, provider } = await load();
    const seen = async () => (await consumer.call("seen", null)) as string[];
    const resyncs = async () => (await consumer.call("resyncs", null)) as string[];
    await consumer.call("watch", null);
    await until(async () => {
      await consumer.call("greet", "ada");
      return (await seen()).length > 0;
    }, "the subscriber to see an event");
    const before = (await seen()).length;

    await provider.restart();
    await until(async () => (await resyncs()).length > 0, "the subscriber to resync");
    expect(await resyncs()).toEqual(["greeter"]);

    await consumer.call("greet", "bob");
    await until(async () => (await seen()).length > before, "the post-restart event");
    expect((await seen()).at(-1)).toBe("bob");
  }, 30_000);

  test("a call while the provider is down fails fast with a typed error", async () => {
    const { consumer, provider } = await load();
    await provider.dispose();
    const error = await consumer.call("greet", "ada").catch((e: unknown) => e);
    expect((error as RpcError).code).toBe(PROVIDER_UNAVAILABLE);
  }, 30_000);
});
