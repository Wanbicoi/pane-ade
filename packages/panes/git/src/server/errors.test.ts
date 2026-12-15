/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { isErrnoError } from "./errors.ts";

function errnoError(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error("boom"), { code });
}

describe("isErrnoError", () => {
  test("accepts an Error carrying a code", () => {
    expect(isErrnoError(errnoError("ENOENT"))).toBe(true);
  });

  test("rejects a plain Error, a string and null", () => {
    expect(isErrnoError(new Error("boom"))).toBe(false);
    expect(isErrnoError("ENOENT")).toBe(false);
    expect(isErrnoError(null)).toBe(false);
  });
});
