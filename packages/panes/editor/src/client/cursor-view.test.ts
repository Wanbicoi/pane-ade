import { describe, expect, test } from "bun:test";
import { parseEditorCursor } from "./cursor-view.ts";

describe("parseEditorCursor", () => {
  test("reads a file with a one-based line and column", () => {
    expect(parseEditorCursor({ path: "/w/a.ts", line: 12, col: 3 })).toEqual({
      path: "/w/a.ts",
      line: 12,
      col: 3,
    });
  });

  test("is no cursor when the view is missing or unreadable", () => {
    for (const raw of [
      undefined,
      null,
      7,
      [],
      { line: 1, col: 1 },
      { path: "/w/a.ts", line: 0, col: 1 },
      { path: "/w/a.ts", line: 1.5, col: 1 },
      { path: "/w/a.ts", line: 1 },
      { path: 4, line: 1, col: 1 },
    ]) {
      expect(parseEditorCursor(raw)).toBeNull();
    }
  });
});
