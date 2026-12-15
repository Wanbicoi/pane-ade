import { describe, expect, test } from "bun:test";
import { createEventPump } from "./event-pump.ts";

const tick = () => new Promise<void>((resolve) => queueMicrotask(() => resolve()));

describe("createEventPump", () => {
  test("delivers events in order", async () => {
    const seen: number[] = [];
    const pump = createEventPump<number>({ deliver: (n) => seen.push(n), onResync: () => {} });
    pump.push(1);
    pump.push(2);
    pump.push(3);
    await tick();
    expect(seen).toEqual([1, 2, 3]);
  });

  test("drops the oldest events past capacity and reports one resync", async () => {
    const seen: number[] = [];
    let resyncs = 0;
    const pump = createEventPump<number>({
      deliver: (n) => seen.push(n),
      onResync: () => {
        resyncs += 1;
      },
      capacity: 3,
    });
    for (let n = 1; n <= 6; n += 1) pump.push(n);
    await tick();
    expect(seen).toEqual([4, 5, 6]);
    expect(resyncs).toBe(1);
  });

  test("a burst within capacity reports no resync", async () => {
    let resyncs = 0;
    const pump = createEventPump<number>({
      deliver: () => {},
      onResync: () => {
        resyncs += 1;
      },
      capacity: 3,
    });
    pump.push(1);
    pump.push(2);
    await tick();
    expect(resyncs).toBe(0);
  });

  test("a delivery that throws does not stop later events or escape", async () => {
    const seen: number[] = [];
    const pump = createEventPump<number>({
      deliver: (n) => {
        if (n === 1) throw new Error("pipe closed");
        seen.push(n);
      },
      onResync: () => {},
    });
    pump.push(1);
    pump.push(2);
    await tick();
    expect(seen).toEqual([2]);
  });

  test("dispose discards queued events", async () => {
    const seen: number[] = [];
    const pump = createEventPump<number>({ deliver: (n) => seen.push(n), onResync: () => {} });
    pump.push(1);
    pump.dispose();
    await tick();
    expect(seen).toEqual([]);
  });
});
