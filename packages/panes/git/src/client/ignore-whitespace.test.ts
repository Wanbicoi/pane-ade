import { describe, expect, test } from "bun:test";
import { diffIgnoringWhitespace } from "./ignore-whitespace.ts";

/** The changed text of each side, so a test reads what was highlighted, not offsets. */
function changed(a: string, b: string): Array<[string, string]> {
  return diffIgnoringWhitespace(a, b).map((change) => [
    a.slice(change.fromA, change.toA),
    b.slice(change.fromB, change.toB),
  ]);
}

describe("diffIgnoringWhitespace", () => {
  test("identical text has no change", () => {
    expect(changed("a\nb\n", "a\nb\n")).toEqual([]);
  });

  test("a reindented line is not a change", () => {
    expect(changed("if (x) {\n  y();\n}\n", "if (x) {\n\ty();\n}\n")).toEqual([]);
  });

  test("trailing whitespace and blank-line padding inside a line are not changes", () => {
    expect(changed("a b  \nc\n", "a   b\nc\n")).toEqual([]);
  });

  test("a real edit is still a change, and it stays inside its own line", () => {
    const a = "one\n  two\nthree\n";
    const b = "one\n    twelve\nthree\n";
    const changes = diffIgnoringWhitespace(a, b);
    expect(changes.length).toBeGreaterThan(0);
    for (const change of changes) {
      expect(change.fromA).toBeGreaterThanOrEqual(a.indexOf("  two"));
      expect(change.toA).toBeLessThanOrEqual(a.indexOf("three"));
      expect(change.fromB).toBeGreaterThanOrEqual(b.indexOf("    twelve"));
      expect(change.toB).toBeLessThanOrEqual(b.indexOf("three"));
    }
  });

  test("an added line is a change on the new side", () => {
    expect(changed("a\nc\n", "a\nb\nc\n")).toEqual([["", "b\n"]]);
  });

  test("a removed line is a change on the old side", () => {
    expect(changed("a\nb\nc\n", "a\nc\n")).toEqual([["b\n", ""]]);
  });

  test("changes after a whitespace-only line keep their own offsets", () => {
    const a = "x\n  y\nz\n";
    const b = "x\n\ty\nZ\n";
    const [only] = diffIgnoringWhitespace(a, b);
    expect(a.slice(only?.fromA, only?.toA)).toBe("z");
    expect(b.slice(only?.fromB, only?.toB)).toBe("Z");
    expect(diffIgnoringWhitespace(a, b)).toHaveLength(1);
  });

  test("text without a final newline is compared whole", () => {
    expect(changed("a\nb", "a\n b")).toEqual([]);
    expect(changed("a\nb", "a\nc")).toEqual([["b", "c"]]);
  });

  test("an empty side against a text is one change", () => {
    expect(changed("", "a\n")).toEqual([["", "a\n"]]);
    expect(changed("a\n", "")).toEqual([["a\n", ""]]);
  });
});
