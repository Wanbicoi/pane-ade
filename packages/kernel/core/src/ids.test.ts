import { afterEach, describe, expect, test } from "bun:test";
import { newId } from "./ids.ts";

const original = crypto.randomUUID;

afterEach(() => {
  crypto.randomUUID = original;
});

describe("newId", () => {
  test("prefixes twelve hex characters", () => {
    expect(newId("p")).toMatch(/^p_[0-9a-f]{12}$/);
  });

  test("differs between calls", () => {
    expect(newId("p")).not.toBe(newId("p"));
  });

  // NOTE: A page opened over plain http from another device (a phone at a LAN
  // address) is not a secure context: the browser leaves randomUUID undefined.
  test("works where crypto.randomUUID is unavailable", () => {
    // @ts-expect-error simulating an insecure browser context
    crypto.randomUUID = undefined;
    expect(newId("p")).toMatch(/^p_[0-9a-f]{12}$/);
  });
});
