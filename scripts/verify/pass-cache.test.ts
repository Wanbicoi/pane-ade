import { describe, expect, test } from "bun:test";
import { covers } from "./pass-cache.ts";

describe("pass cache coverage", () => {
  test("a full pass covers every mode", () => {
    expect(covers("full", "full")).toBe(true);
    expect(covers("full", "default")).toBe(true);
    expect(covers("full", "commit")).toBe(true);
  });

  test("a default pass covers a commit run but not a full one", () => {
    expect(covers("default", "commit")).toBe(true);
    expect(covers("default", "full")).toBe(false);
  });

  test("a commit pass covers only a commit run", () => {
    expect(covers("commit", "commit")).toBe(true);
    expect(covers("commit", "default")).toBe(false);
    expect(covers("commit", "full")).toBe(false);
  });
});
