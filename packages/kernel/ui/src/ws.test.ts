import { describe, expect, test } from "bun:test";
import { createPushClient } from "./push.ts";
import { FakeTransport } from "./test-support.ts";
import { PaneAdeSocket } from "./ws.ts";

function setup() {
  const push = createPushClient();
  const transports: FakeTransport[] = [];
  const socket = new PaneAdeSocket({
    push,
    url: "ws://test/ws",
    createTransport: () => {
      const transport = new FakeTransport();
      transports.push(transport);
      return transport;
    },
  });
  return { push, socket, transports };
}

describe("socket", () => {
  test("connect is idempotent and forwards push frames", () => {
    const { push, socket, transports } = setup();
    const seen: unknown[] = [];
    push.onAny((_method, params) => seen.push(params));

    socket.connect();
    socket.connect();
    expect(transports).toHaveLength(1);
    expect(socket.connected).toBe(false);

    transports[0]?.open();
    expect(socket.connected).toBe(true);
    transports[0]?.message(JSON.stringify({ method: "demo.event", params: { value: 1 } }));
    expect(seen).toEqual([{ value: 1 }]);
  });

  test("close drops the transport and stops reconnecting", () => {
    const { socket, transports } = setup();
    socket.connect();
    transports[0]?.open();

    socket.close();
    expect(socket.connected).toBe(false);
    expect(transports[0]?.closed).toBe(true);

    expect(transports).toHaveLength(1);
  });

  test("connect after close starts a fresh transport", () => {
    const { socket, transports } = setup();
    socket.connect();
    socket.close();
    socket.connect();

    expect(transports).toHaveLength(2);
    transports[1]?.open();
    expect(socket.connected).toBe(true);
  });

  test("a late event from a closed transport cannot change the new connection", () => {
    const { push, socket, transports } = setup();
    const seen: unknown[] = [];
    push.onAny((_method, params) => seen.push(params));

    socket.connect();
    const retired = transports[0];
    socket.close();
    socket.connect();
    transports[1]?.open();

    // NOTE: The retired transport's close and message events arrive after reconnect.
    retired?.message(JSON.stringify({ method: "demo.event", params: { stale: true } }));
    retired?.close();

    expect(socket.connected).toBe(true);
    expect(seen).toEqual([]);
  });

  test("disconnect is close", () => {
    const { socket, transports } = setup();
    socket.connect();
    socket.disconnect();
    expect(transports[0]?.closed).toBe(true);
    expect(socket.connected).toBe(false);
  });
});
