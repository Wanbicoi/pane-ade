import { describe, expect, spyOn, test } from "bun:test";
import { createPushClient } from "./push.ts";

const push = createPushClient();

const objectParser = {
  safeParse(raw: unknown): { success: true; data: Record<string, unknown> } | { success: false } {
    return typeof raw === "object" && raw !== null
      ? { success: true, data: raw as Record<string, unknown> }
      : { success: false };
  },
};

describe("push client", () => {
  test("delivers parsed params to the matching schema", () => {
    const seen: Array<Record<string, unknown>> = [];
    const off = push.on("demo.event", objectParser, (params) => seen.push(params));
    push.receive(JSON.stringify({ method: "demo.event", params: { value: 1 } }));
    expect(seen).toEqual([{ value: 1 }]);
    off();
  });

  test("drops frames that fail the subscription schema", () => {
    const seen: unknown[] = [];
    const off = push.on("demo.invalid", objectParser, (params) => seen.push(params));
    push.receive(JSON.stringify({ method: "demo.invalid", params: "not-an-object" }));
    expect(seen).toEqual([]);
    off();
  });

  test("onAny receives method and raw params", () => {
    const seen: Array<[string, unknown]> = [];
    const off = push.onAny((method, params) => seen.push([method, params]));
    push.receive(JSON.stringify({ method: "demo.raw", params: { value: 2 } }));
    expect(seen).toEqual([["demo.raw", { value: 2 }]]);
    off();
  });

  test("unsubscribe stops delivery", () => {
    const seen: unknown[] = [];
    const off = push.on("demo.off", objectParser, (params) => seen.push(params));
    off();
    push.receive(JSON.stringify({ method: "demo.off", params: { value: 3 } }));
    expect(seen).toEqual([]);
  });

  test("ignores malformed frames and warns once", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const seen: unknown[] = [];
    const off = push.onAny((_method, params) => seen.push(params));
    push.receive("not json");
    push.receive(JSON.stringify({ params: {} }));
    expect(seen).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
    off();
  });

  test("a throwing handler does not stop the next handler", () => {
    const error = spyOn(console, "error").mockImplementation(() => {});
    const seen: unknown[] = [];
    const first = push.on("demo.throw", objectParser, () => {
      throw new Error("boom");
    });
    const second = push.on("demo.throw", objectParser, (params) => seen.push(params));
    push.receive(JSON.stringify({ method: "demo.throw", params: { value: 4 } }));
    expect(seen).toEqual([{ value: 4 }]);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
    first();
    second();
  });

  test("a throwing onAny handler does not stop the next handler", () => {
    const error = spyOn(console, "error").mockImplementation(() => {});
    const seen: unknown[] = [];
    const first = push.onAny(() => {
      throw new Error("boom");
    });
    const second = push.onAny((method) => seen.push(method));
    push.receive(JSON.stringify({ method: "demo.raw.throw", params: {} }));
    expect(seen).toEqual(["demo.raw.throw"]);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
    first();
    second();
  });
});
