import { describe, expect, test } from "bun:test";
import { isMarkdownPath } from "./paths.ts";

describe("isMarkdownPath", () => {
  test("matches markdown extensions", () => {
    expect(isMarkdownPath("/a/README.md")).toBe(true);
    expect(isMarkdownPath("/a/README.MARKDOWN")).toBe(true);
    expect(isMarkdownPath("/a/README.txt")).toBe(false);
  });
});
