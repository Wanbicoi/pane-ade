/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { changeCollapsedToDepth, expandedToDepth, hasExpandedSibling } from "./collapse.ts";

describe("expandedToDepth", () => {
  test("keeps the root and folders above the target level expanded", () => {
    expect(
      expandedToDepth(
        ["", "packages", "packages/apps", "packages/apps/cli", "docs", "docs/plans"],
        1,
      ),
    ).toEqual(["", "packages", "docs"]);
  });

  test("collapses every top-level folder at depth zero", () => {
    expect(expandedToDepth(["", "packages", "docs"], 0)).toEqual([""]);
  });

  test("never drops the root listing", () => {
    expect(expandedToDepth([""], 3)).toEqual([""]);
  });
});

describe("changeCollapsedToDepth", () => {
  const paths = ["a.ts", "docs/guide.md", "src/b.ts", "src/nested/c.ts"];

  test("collapses every change folder at depth zero", () => {
    expect(changeCollapsedToDepth(paths, 0)).toEqual(["docs", "src", "src/nested"]);
  });

  test("keeps the target level open and collapses deeper folders", () => {
    expect(changeCollapsedToDepth(paths, 1)).toEqual(["src/nested"]);
  });

  test("ignores root-level files", () => {
    expect(changeCollapsedToDepth(["a.ts"], 0)).toEqual([]);
  });
});

describe("hasExpandedSibling", () => {
  const open = (set: string[]) => (relative: string) => set.includes(relative);
  const folders = ["a", "b", "a/x", "a/y"];
  test("false when no other sibling is open", () => {
    expect(hasExpandedSibling("a", folders, open(["a"]))).toBe(false);
  });
  test("true when a sibling under the same parent is open", () => {
    expect(hasExpandedSibling("a", folders, open(["a", "b"]))).toBe(true);
    expect(hasExpandedSibling("a/x", folders, open(["a", "a/y"]))).toBe(true);
  });
  test("ignores open folders under other parents", () => {
    expect(hasExpandedSibling("a/x", folders, open(["a", "b"]))).toBe(false);
  });
});
