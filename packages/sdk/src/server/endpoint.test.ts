import { describe, expect, test } from "bun:test";
import { PaneAdeError } from "@pane-ade/core";
import { defineContract } from "../shared/contract.ts";
import { serviceKey } from "../shared/service-key.ts";
import { localEndpoint, remoteService, serializingEndpoint } from "./endpoint.ts";
import { ServiceRegistry } from "./services.ts";

const isStrings = (raw: unknown) =>
  Array.isArray(raw) && raw.every((item) => typeof item === "string")
    ? { success: true as const, data: raw as readonly unknown[] }
    : { success: false as const };
const isString = (raw: unknown) =>
  typeof raw === "string" ? { success: true as const, data: raw } : { success: false as const };

interface Greeter {
  greet(name: string): Promise<string>;
  onGreeted(handler: (name: string) => void): () => void;
}

const contract = defineContract({
  id: "greeter",
  version: { major: 1, minor: 0 },
  methods: { greet: { params: { safeParse: isStrings }, result: { safeParse: isString } } },
  events: { greeted: { subscribe: "onGreeted", payload: { safeParse: isString } } },
});

function makeGreeter() {
  const handlers = new Set<(name: string) => void>();
  const greeter: Greeter = {
    async greet(name) {
      for (const handler of handlers) handler(name);
      return `hello ${name}`;
    },
    onGreeted(handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
  };
  return greeter;
}

describe("localEndpoint", () => {
  test("calls the implementation with positional arguments", async () => {
    const endpoint = localEndpoint(contract, makeGreeter());
    expect(await endpoint.call("greet", ["ada"])).toBe("hello ada");
  });

  test("rejects arguments that do not match the contract", async () => {
    const endpoint = localEndpoint(contract, makeGreeter());
    const error = await endpoint.call("greet", [42]).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(PaneAdeError);
    expect(error).toMatchObject({ code: "CONTRACT_MISMATCH" });
  });

  test("rejects a result that drifts from the contract", async () => {
    const drifting = { greet: async () => 7 };
    const endpoint = localEndpoint(contract, drifting);
    const error = await endpoint.call("greet", ["ada"]).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(PaneAdeError);
    expect(error).toMatchObject({ code: "CONTRACT_MISMATCH" });
  });

  test("rejects an unknown method", async () => {
    const endpoint = localEndpoint(contract, makeGreeter());
    const error = await endpoint.call("nope", []).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(PaneAdeError);
    expect(error).toMatchObject({ code: "CONTRACT_UNKNOWN_METHOD" });
  });

  test("rejects a method the implementation does not define", async () => {
    const endpoint = localEndpoint(contract, {});
    const error = await endpoint.call("greet", ["ada"]).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(PaneAdeError);
    expect(error).toMatchObject({ code: "CONTRACT_UNIMPLEMENTED" });
  });

  test("rejects an unknown event", () => {
    const endpoint = localEndpoint(contract, makeGreeter());
    const error = (() => {
      try {
        endpoint.subscribe("missing", () => {});
      } catch (caught) {
        return caught;
      }
      throw new Error("expected the subscribe to throw");
    })();
    expect(error).toBeInstanceOf(PaneAdeError);
    expect(error).toMatchObject({ code: "CONTRACT_UNKNOWN_EVENT" });
  });

  test("subscribes through the contract's subscribe method", async () => {
    const greeter = makeGreeter();
    const endpoint = localEndpoint(contract, greeter);
    const seen: unknown[] = [];
    const off = endpoint.subscribe("greeted", (payload) => seen.push(payload));
    await greeter.greet("ada");
    off();
    await greeter.greet("bob");
    expect(seen).toEqual(["ada"]);
  });
});

describe("remoteService over a serializing endpoint", () => {
  test("a typed client behaves like the original implementation", async () => {
    const greeter = makeGreeter();
    const client = remoteService<Greeter>(
      contract,
      serializingEndpoint(localEndpoint(contract, greeter)),
    );
    const seen: string[] = [];
    const off = client.onGreeted((name) => seen.push(name));
    expect(await client.greet("ada")).toBe("hello ada");
    off();
    expect(seen).toEqual(["ada"]);
  });

  test("a value JSON cannot carry fails the way it would over stdio", async () => {
    const endpoint = serializingEndpoint({
      call: async () => ({ ok: true }),
      subscribe: () => () => {},
    });
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    await expect(endpoint.call("x", [cyclic])).rejects.toThrow();
  });
});

describe("ServiceRegistry.endpoint", () => {
  test("exposes a provided service through its key's contract", async () => {
    const key = serviceKey<Greeter>("greeter", { contract });
    const registry = new ServiceRegistry();
    registry.provide(key, makeGreeter());
    expect(await registry.endpoint("greeter")?.call("greet", ["ada"])).toBe("hello ada");
  });

  test("returns undefined without a contract or a provider", () => {
    const registry = new ServiceRegistry();
    registry.provide(serviceKey<object>("plain"), {});
    expect(registry.endpoint("plain")).toBeUndefined();
    expect(registry.endpoint("missing")).toBeUndefined();
  });
});
