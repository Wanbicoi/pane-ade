import { describe, expect, test } from "bun:test";
import { PaneAdeError } from "@pane-ade/core";
import { z } from "zod";
import { defineContract } from "../shared/contract.ts";
import { serviceKey } from "../shared/service-key.ts";
import {
  planServices,
  type ServiceConsumer,
  ServiceRegistry,
  ServiceUnavailableError,
} from "./services.ts";

const GIT = serviceKey<{ status(): string }>("git");
const TERMINAL = serviceKey<{ run(): void }>("terminal");
const AGENTS = serviceKey<{ list(): string[] }>("agents");

function errorOf(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

describe("ServiceRegistry", () => {
  test("returns a provided service typed by its key", () => {
    const registry = new ServiceRegistry();
    registry.provide(GIT, { status: () => "clean" });
    expect(registry.require(GIT).status()).toBe("clean");
    expect(registry.get(TERMINAL)).toBeUndefined();
  });

  test("require throws ServiceUnavailableError when nothing provides the key", () => {
    const registry = new ServiceRegistry();
    const error = errorOf(() => registry.require(GIT));
    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect(error).toBeInstanceOf(PaneAdeError);
    expect(error).toMatchObject({ code: "SERVICE_UNAVAILABLE", serviceId: "git" });
  });

  test("a second provider of one key is refused", () => {
    const registry = new ServiceRegistry();
    registry.provide(GIT, { status: () => "a" });
    const error = errorOf(() => registry.provide(GIT, { status: () => "b" }));
    expect(error).toBeInstanceOf(PaneAdeError);
    expect(error).toMatchObject({ code: "SERVICE_ALREADY_PROVIDED" });
  });

  test("scope lets a pane read what it provides itself", () => {
    const registry = new ServiceRegistry();
    registry.provide(GIT, { status: () => "own" });
    const access = registry.scope("git", { provides: [GIT] });
    expect(access.require(GIT).status()).toBe("own");
  });

  test("scope allows declared keys and refuses undeclared ones", () => {
    const registry = new ServiceRegistry();
    registry.provide(GIT, { status: () => "clean" });
    registry.provide(TERMINAL, { run: () => {} });
    const access = registry.scope("agents", { requires: [GIT, TERMINAL] });
    expect(access.require(GIT).status()).toBe("clean");
    expect(access.require(TERMINAL)).toBeDefined();
    const error = errorOf(() => access.require(AGENTS));
    expect(error).toBeInstanceOf(PaneAdeError);
    expect(error).toMatchObject({ code: "SERVICE_UNDECLARED" });
  });
});

describe("planServices", () => {
  test("orders providers before consumers", () => {
    const plan = planServices([
      { id: "agents", requires: [GIT, TERMINAL] },
      { id: "terminal", provides: [TERMINAL] },
      { id: "git", provides: [GIT] },
    ]);
    expect(plan.order.indexOf("git")).toBeLessThan(plan.order.indexOf("agents"));
    expect(plan.order.indexOf("terminal")).toBeLessThan(plan.order.indexOf("agents"));
    expect(plan.failed.size).toBe(0);
  });

  test("a required service nobody provides fails the dependent only", () => {
    const plan = planServices([{ id: "agents", requires: [GIT] }, { id: "terminal" }]);
    expect([...plan.failed.keys()]).toEqual(["agents"]);
    expect(plan.failed.get("agents")).toContain("no pane provides");
    expect(plan.order).toContain("terminal");
  });

  test("failure propagates through a required chain", () => {
    const plan = planServices([
      { id: "a", requires: [GIT] },
      { id: "b", provides: [TERMINAL], requires: [serviceKey("missing")] },
      { id: "c", requires: [TERMINAL] },
      { id: "git", provides: [GIT] },
    ]);
    expect(plan.failed.has("b")).toBe(true);
    expect(plan.failed.get("c")).toContain('"b" failed');
    expect(plan.failed.has("a")).toBe(false);
  });

  test("a dependency cycle throws and names the path", () => {
    const error = errorOf(() =>
      planServices([
        { id: "a", provides: [GIT], requires: [TERMINAL] },
        { id: "b", provides: [TERMINAL], requires: [GIT] },
      ]),
    );
    expect(error).toBeInstanceOf(PaneAdeError);
    expect(error).toMatchObject({
      code: "SERVICE_DEPENDENCY_CYCLE",
      message: expect.stringContaining("a -> b -> a"),
    });
  });

  test("two providers of one key throw", () => {
    const error = errorOf(() =>
      planServices([
        { id: "a", provides: [GIT] },
        { id: "b", provides: [GIT] },
      ]),
    );
    expect(error).toBeInstanceOf(PaneAdeError);
    expect(error).toMatchObject({
      code: "SERVICE_DUPLICATE_PROVIDER",
      message: expect.stringContaining("provided by both"),
    });
  });
});

describe("a scoped service", () => {
  const CONTRACT = defineContract({
    id: "tally",
    version: { major: 1, minor: 0 },
    methods: { next: { params: z.tuple([]), result: z.number() } },
  });
  const TALLY = serviceKey<{ next(): number }>("tally", { contract: CONTRACT });
  const consumerOf = (id: string): ServiceConsumer => ({ id, onEnd: () => () => {} });

  function counting() {
    const registry = new ServiceRegistry();
    const made: string[] = [];
    registry.provideScoped(TALLY, (consumer) => {
      made.push(consumer.id);
      let count = 0;
      return { next: () => ++count };
    });
    return { registry, made };
  }

  test("gives each calling pane process its own implementation, kept for its life", async () => {
    const { registry } = counting();
    const first = consumerOf("terminal");
    const second = consumerOf("acp");
    expect(await registry.endpoint("tally", first)?.call("next", [])).toBe(1);
    expect(await registry.endpoint("tally", first)?.call("next", [])).toBe(2);
    expect(await registry.endpoint("tally", second)?.call("next", [])).toBe(1);
  });

  test("a new life of the same pane is a new consumer, so it starts clean", async () => {
    const { registry } = counting();
    expect(await registry.endpoint("tally", consumerOf("terminal"))?.call("next", [])).toBe(1);
    expect(await registry.endpoint("tally", consumerOf("terminal"))?.call("next", [])).toBe(1);
  });

  test("code inside the server shares one implementation that never ends", () => {
    const { registry, made } = counting();
    expect(registry.require(TALLY).next()).toBe(1);
    expect(registry.require(TALLY).next()).toBe(2);
    expect(made).toEqual(["server"]);
  });
});
