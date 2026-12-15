import { describe, expect, test } from "bun:test";
import { EventBus } from "./event-bus.ts";

type Events = { ping: number; pong: string };

describe("EventBus", () => {
  test("delivers payloads to every handler", () => {
    const bus = new EventBus<Events>();
    const seen: number[] = [];
    bus.on("ping", (value) => seen.push(value));
    bus.on("ping", (value) => seen.push(value * 10));

    bus.emit("ping", 2);
    expect(seen).toEqual([2, 20]);
  });

  test("off removes one handler and tolerates repeats", () => {
    const bus = new EventBus<Events>();
    const seen: number[] = [];
    const handler = (value: number) => seen.push(value);
    const unsubscribe = bus.on("ping", handler);

    unsubscribe();
    unsubscribe();
    bus.emit("ping", 1);
    expect(seen).toEqual([]);
  });

  test("a one-shot unsubscribe does not disturb later subscriptions", () => {
    const bus = new EventBus<Events>();
    const seen: number[] = [];
    const first = (value: number) => seen.push(value);
    const off = bus.on("ping", first);
    off();
    bus.on("ping", (value) => seen.push(value * 2));

    bus.emit("ping", 3);
    expect(seen).toEqual([6]);
  });

  test("removeAll clears every event", () => {
    const bus = new EventBus<Events>();
    const seen: string[] = [];
    bus.on("ping", () => seen.push("ping"));
    bus.on("pong", (value) => seen.push(value));

    bus.removeAll();
    bus.emit("ping", 1);
    bus.emit("pong", "pong");
    expect(seen).toEqual([]);
  });
});
