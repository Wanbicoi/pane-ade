import { describe, expect, test } from "bun:test";
import { DisposableStore } from "./disposal.ts";

describe("DisposableStore", () => {
  test("disposes in reverse order", () => {
    const ran: string[] = [];
    const store = new DisposableStore();
    store.add(() => ran.push("first"));
    store.add(() => ran.push("last"));
    store.dispose();
    expect(ran).toEqual(["last", "first"]);
  });

  test("runs every disposable and reports a failure after the loop", () => {
    const ran: string[] = [];
    const store = new DisposableStore();
    store.add(() => ran.push("first"));
    store.add(() => {
      ran.push("throw");
      throw new Error("boom");
    });
    store.add(() => ran.push("last"));

    expect(() => store.dispose()).toThrow(AggregateError);
    expect(ran).toEqual(["last", "throw", "first"]);
  });

  test("dispose is idempotent even after a failure", () => {
    let calls = 0;
    const store = new DisposableStore();
    store.add(() => {
      calls += 1;
      throw new Error("boom");
    });

    expect(() => store.dispose()).toThrow(AggregateError);
    expect(() => store.dispose()).not.toThrow();
    expect(calls).toBe(1);
  });
});
