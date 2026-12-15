import { describe, expect, test } from "bun:test";
import { createUiClient } from "@pane-ade/ui/host";
import { fakeTrpc } from "@pane-ade/ui/test-support";
import { watchServerRestart } from "./server-restart.ts";

class FakeTransport {
  private readonly listeners = new Map<string, Array<(event: MessageEvent) => void>>();

  addEventListener(
    type: "open" | "close" | "message",
    listener: (event: MessageEvent) => void,
  ): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close(): void {}

  open(): void {
    for (const listener of this.listeners.get("open") ?? []) {
      listener(new MessageEvent("open"));
    }
  }
}

// Each query answers with the next value from `answers`; a `null` answer rejects.
function setup(answers: Array<string | null>) {
  const transport = new FakeTransport();
  const client = createUiClient({ createTransport: () => transport });
  client.trpc = fakeTrpc({
    query: () => {
      const next = answers.shift();
      if (next === null || next === undefined) return Promise.reject(new Error("offline"));
      return Promise.resolve({ startedAt: next });
    },
  }).client;
  client.socket.connect();
  const reloads: number[] = [];
  const stop = watchServerRestart(client, () => reloads.push(1));
  const settle = () => new Promise((done) => setTimeout(done, 0));
  return { transport, reloads, settle, stop };
}

describe("server restart reload", () => {
  test("keeps the page when the socket reopens to the same server", async () => {
    const { transport, reloads, settle } = setup(["t0", "t0"]);
    transport.open();
    await settle();
    transport.open();
    await settle();
    expect(reloads).toEqual([]);
  });

  test("reloads when the socket reopens to a new server process", async () => {
    const { transport, reloads, settle } = setup(["t0", "t1"]);
    transport.open();
    await settle();
    transport.open();
    await settle();
    expect(reloads).toEqual([1]);
  });

  test("reloads only once even when several opens see the new server", async () => {
    const { transport, reloads, settle } = setup(["t0", "t1", "t1", "t1"]);
    transport.open();
    await settle();
    transport.open();
    transport.open();
    transport.open();
    await settle();
    expect(reloads).toEqual([1]);
  });

  test("a failed query leaves the baseline unset and does not reload", async () => {
    const { transport, reloads, settle } = setup([null, "t0", "t0"]);
    transport.open();
    await settle();
    transport.open();
    await settle();
    transport.open();
    await settle();
    expect(reloads).toEqual([]);
  });

  test("stops watching after the returned function runs, even mid-query", async () => {
    const { transport, reloads, settle, stop } = setup(["t0", "t1"]);
    transport.open();
    await settle();
    transport.open();
    stop();
    await settle();
    expect(reloads).toEqual([]);
  });
});
