import { describe, expect, test } from "bun:test";
import { OutputCoalescer } from "./coalesce.ts";

type CoalesceClock = ConstructorParameters<typeof OutputCoalescer>[2] & object;

function fakeClock() {
  const timers = new Map<number, () => void>();
  let next = 1;
  const clock: CoalesceClock = {
    set: (callback) => {
      const id = next++;
      timers.set(id, callback);
      return id;
    },
    clear: (handle) => {
      timers.delete(handle as number);
    },
  };
  return {
    clock,
    pending: () => timers.size,
    tick() {
      const [id, callback] = [...timers.entries()][0] ?? [];
      if (id === undefined || !callback) return;
      timers.delete(id);
      callback();
    },
  };
}

function setup(maxChars = 1000) {
  const sent: string[] = [];
  const time = fakeClock();
  const coalescer = new OutputCoalescer(
    (data) => sent.push(data),
    { intervalMs: 12, maxChars },
    time.clock,
  );
  return { sent, time, coalescer };
}

describe("OutputCoalescer", () => {
  test("sends the first chunk after idle immediately", () => {
    const { sent, coalescer } = setup();
    coalescer.push("a");
    expect(sent).toEqual(["a"]);
  });

  test("joins chunks inside the window and sends them when it closes", () => {
    const { sent, time, coalescer } = setup();
    coalescer.push("a");
    coalescer.push("b");
    coalescer.push("c");
    expect(sent).toEqual(["a"]);
    time.tick();
    expect(sent).toEqual(["a", "bc"]);
  });

  test("returns to idle after a quiet window", () => {
    const { sent, time, coalescer } = setup();
    coalescer.push("a");
    time.tick();
    expect(time.pending()).toBe(0);
    coalescer.push("b");
    expect(sent).toEqual(["a", "b"]);
  });

  test("keeps batching while output continues", () => {
    const { sent, time, coalescer } = setup();
    coalescer.push("a");
    coalescer.push("b");
    time.tick();
    coalescer.push("c");
    expect(time.pending()).toBe(1);
    time.tick();
    expect(sent).toEqual(["a", "b", "c"]);
  });

  test("flushes early once the batch reaches maxChars", () => {
    const { sent, coalescer } = setup(4);
    coalescer.push("a");
    coalescer.push("bb");
    expect(sent).toEqual(["a"]);
    coalescer.push("cc");
    expect(sent).toEqual(["a", "bbcc"]);
  });

  test("flush sends pending output before a following event", () => {
    const { sent, coalescer } = setup();
    coalescer.push("a");
    coalescer.push("b");
    coalescer.flush();
    expect(sent).toEqual(["a", "b"]);
  });

  test("flush with nothing pending emits nothing", () => {
    const { sent, coalescer } = setup();
    coalescer.flush();
    expect(sent).toEqual([]);
  });

  test("ignores empty chunks", () => {
    const { sent, time, coalescer } = setup();
    coalescer.push("");
    expect(sent).toEqual([]);
    expect(time.pending()).toBe(0);
  });

  test("dispose drops pending output and cancels the window", () => {
    const { sent, time, coalescer } = setup();
    coalescer.push("a");
    coalescer.push("b");
    coalescer.dispose();
    expect(time.pending()).toBe(0);
    time.tick();
    expect(sent).toEqual(["a"]);
  });
});
