import { describe, expect, test } from "bun:test";
import { parseRange } from "./range.ts";

describe("parseRange", () => {
  test("a bare revision compares it with the working tree", () => {
    expect(parseRange("abc123")).toEqual({ base: "abc123", head: null, mergeBase: false });
  });

  test("two dots compare two commits", () => {
    expect(parseRange("main..pane")).toEqual({
      base: "main",
      head: "pane",
      mergeBase: false,
    });
  });

  test("three dots compare against the merge-base", () => {
    expect(parseRange("main...HEAD")).toEqual({ base: "main", head: "HEAD", mergeBase: true });
  });

  test("an empty side means HEAD", () => {
    expect(parseRange("abc..")).toEqual({ base: "abc", head: "HEAD", mergeBase: false });
    expect(parseRange("...abc")).toEqual({ base: "HEAD", head: "abc", mergeBase: true });
  });

  test("keeps revision syntax such as HEAD~3 and tags with slashes", () => {
    expect(parseRange("HEAD~3")?.base).toBe("HEAD~3");
    expect(parseRange("origin/main...HEAD")?.base).toBe("origin/main");
  });

  test("refuses empty, option-like, spaced and over-long specs", () => {
    for (const spec of [
      "",
      "  ",
      "--output=x",
      "a..--bad",
      "a b",
      "a\n..b",
      "a..b..c",
      "x".repeat(300),
    ]) {
      expect(parseRange(spec)).toBeNull();
    }
  });
});
