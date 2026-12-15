import { describe, expect, test } from "bun:test";
import { compareChangePaths, parseReviewView, reviewMatches } from "./contract/index.ts";

function sorted(paths: string[]): string[] {
  return [...paths].sort(compareChangePaths);
}

describe("reviewMatches", () => {
  const pane = (config: unknown) => ({ type: "review", config });
  const wanted = { workspaceId: "w1", range: "main...HEAD" };

  test("matches a review of the same workspace, root and range, scrolled anywhere", () => {
    expect(reviewMatches(pane({ range: "main...HEAD", focus: "a.ts" }), "w1", wanted)).toBe(true);
  });

  test("falls back to the pane's own workspace", () => {
    expect(reviewMatches(pane({ range: "main...HEAD" }), "w1", wanted)).toBe(true);
    expect(reviewMatches(pane({ range: "main...HEAD" }), "w2", wanted)).toBe(false);
    expect(reviewMatches(pane({ range: "main...HEAD" }), null, wanted)).toBe(false);
  });

  test("tells ranges and roots apart", () => {
    expect(reviewMatches(pane({ range: "HEAD" }), "w1", wanted)).toBe(false);
    expect(reviewMatches(pane({ range: "main...HEAD", root: "/wt" }), "w1", wanted)).toBe(false);
    expect(
      reviewMatches(pane({ range: "main...HEAD", root: "/wt" }), "w1", { ...wanted, root: "/wt" }),
    ).toBe(true);
  });

  test("ignores other pane types and unreadable configs", () => {
    expect(reviewMatches({ ...pane({ range: "main...HEAD" }), type: "diff" }, "w1", wanted)).toBe(
      false,
    );
    expect(reviewMatches(pane("nonsense"), "w1", wanted)).toBe(false);
  });
});

describe("parseReviewView", () => {
  test("reads the top file", () => {
    expect(parseReviewView({ top: "a.ts" })).toEqual({ top: "a.ts" });
  });

  test("has no top file for anything unreadable", () => {
    expect(parseReviewView(undefined)).toEqual({ top: undefined });
    expect(parseReviewView({ top: 3 })).toEqual({ top: undefined });
  });
});

describe("compareChangePaths", () => {
  test("lists folders before files at every level, like a file tree", () => {
    expect(sorted(["a.ts", "src/b.ts", "src/nested/c.ts", "z/d.ts"])).toEqual([
      "src/nested/c.ts",
      "src/b.ts",
      "z/d.ts",
      "a.ts",
    ]);
  });

  test("compares names without case", () => {
    expect(sorted(["b.ts", "A.ts", "c.ts"])).toEqual(["A.ts", "b.ts", "c.ts"]);
  });

  test("keeps a dot-prefixed folder next to its siblings by name", () => {
    expect(sorted(["src/x.ts", ".github/ci.yml"])).toEqual([".github/ci.yml", "src/x.ts"]);
  });
});
