import { describe, expect, test } from "bun:test";
import { VERSION } from "@pane-ade/core";
import type { NotificationInput } from "@pane-ade/ui";
import { createUiClient } from "@pane-ade/ui/host";
import { fakeTrpc } from "@pane-ade/ui/test-support";
import { watchUpgrade } from "./upgrade-notice.ts";

class FakeTransport {
  private readonly listeners = new Map<string, Array<(event: MessageEvent) => void>>();

  addEventListener(type: "open" | "close" | "message", listener: (event: MessageEvent) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close(): void {}

  open(): void {
    for (const listener of this.listeners.get("open") ?? []) listener(new MessageEvent("open"));
  }
}

function setup(upgradedFrom: string | null, announced: string | null = null) {
  const transport = new FakeTransport();
  const client = createUiClient({ createTransport: () => transport });
  client.trpc = fakeTrpc({ query: () => Promise.resolve({ upgradedFrom }) }).client;
  client.socket.connect();
  const shown: NotificationInput[] = [];
  let stored = announced;
  watchUpgrade(client, {
    announced: () => stored,
    remember: (upgrade) => {
      stored = upgrade;
    },
    notify: (input) => shown.push(input),
  });
  const open = async () => {
    transport.open();
    await new Promise((done) => setTimeout(done, 0));
  };
  return { shown, open };
}

// @unit client.upgrade-notice-test The upgrade toast shows once per upgrade and only after one
describe("watchUpgrade", () => {
  test("announces an upgrade once, even across reconnects", async () => {
    const { shown, open } = setup("0.1.0");
    await open();
    await open();
    expect(shown).toHaveLength(1);
    expect(shown[0]?.message).toBe(`pane-ade was upgraded from 0.1.0 to ${VERSION}`);
  });

  test("stays quiet without an upgrade or when this browser already saw it", async () => {
    const none = setup(null);
    await none.open();
    const seen = setup("0.1.0", `0.1.0->${VERSION}`);
    await seen.open();
    expect([...none.shown, ...seen.shown]).toEqual([]);
  });
});
