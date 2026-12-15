import { describe, expect, test } from "bun:test";
import { errorMessage, PaneAdeError } from "./errors.ts";

describe("errorMessage", () => {
  test("reads an Error message", () => {
    expect(errorMessage(new Error("boom"))).toBe("boom");
    expect(errorMessage(new PaneAdeError("bad input"))).toBe("bad input");
  });

  test("includes the cause chain", () => {
    const error = new Error("outer", { cause: new Error("inner", { cause: "root" }) });
    expect(errorMessage(error)).toBe("outer: inner: root");
  });

  test("reads a non-Error value", () => {
    expect(errorMessage("plain")).toBe("plain");
    expect(errorMessage(42)).toBe("42");
    expect(errorMessage(undefined)).toBe("undefined");
  });

  test("stops on a cause cycle", () => {
    const first = new Error("first");
    const second = new Error("second", { cause: first });
    first.cause = second;
    expect(errorMessage(first)).toBe("first: second");
  });
});
