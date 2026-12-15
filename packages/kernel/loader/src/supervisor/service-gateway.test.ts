import { describe, expect, test } from "bun:test";
import type { ServiceConsumer } from "@pane-ade/sdk/server";
import { createServiceGateway } from "./service-gateway.ts";

const signal = new AbortController().signal;

function gateway() {
  const seen: ServiceConsumer[] = [];
  const created = createServiceGateway({
    id: "terminal",
    callable: new Set(["kernel"]),
    getPeer: () => null,
    services: async () => ({
      endpoint: (_id, consumer) => {
        if (consumer) seen.push(consumer);
        return { call: async () => null, subscribe: () => () => {} };
      },
    }),
  });
  const call = () =>
    created.handleRequest(
      "kernel.service.call",
      { service: "kernel", method: "ping", params: [] },
      signal,
    );
  return { created, call, seen };
}

describe("the consumer a service sees", () => {
  test("is the same for every call of one spawn of the child", async () => {
    const { call, seen } = gateway();
    await call();
    await call();
    expect(seen[0]).toBe(seen[1]);
    expect(seen[0]?.id).toBe("terminal");
  });

  test("ends when the child's process ends, and the next spawn is a new consumer", async () => {
    const { created, call, seen } = gateway();
    await call();
    let ended = 0;
    seen[0]?.onEnd(() => ended++);
    created.reset();
    expect(ended).toBe(1);
    await call();
    expect(seen[1]).not.toBe(seen[0]);
    created.reset();
    expect(ended).toBe(1);
  });

  test("one handler failing to let go does not stop the others", async () => {
    const { created, call, seen } = gateway();
    await call();
    let ended = 0;
    seen[0]?.onEnd(() => {
      throw new Error("stuck");
    });
    seen[0]?.onEnd(() => ended++);
    expect(() => created.reset()).not.toThrow();
    expect(ended).toBe(1);
  });
});
