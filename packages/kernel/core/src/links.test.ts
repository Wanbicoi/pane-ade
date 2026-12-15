import { describe, expect, test } from "bun:test";
import { parseExternalUrl } from "./links.ts";

const MAX_URL_LENGTH = 2048;

describe("parseExternalUrl", () => {
  test("accepts http and https URLs", () => {
    expect(parseExternalUrl("https://example.com/a?b=1#c")).toBe("https://example.com/a?b=1#c");
    expect(parseExternalUrl("http://example.com")).toBe("http://example.com/");
  });

  test("trims surrounding whitespace and normalizes the scheme", () => {
    expect(parseExternalUrl("  HTTPS://Example.COM/Path  ")).toBe("https://example.com/Path");
  });

  test("rejects every other scheme", () => {
    for (const value of [
      "javascript:alert(1)",
      "data:text/html,hi",
      "file:///etc/passwd",
      "blob:https://example.com/abc",
      "about:blank",
      "mailto:someone@example.com",
      "ftp://example.com/file",
      "//example.com/a",
      "example.com/a",
    ]) {
      expect(parseExternalUrl(value)).toBeNull();
    }
  });

  test("rejects URLs with embedded credentials", () => {
    expect(parseExternalUrl("https://user:pass@example.com/")).toBeNull();
    expect(parseExternalUrl("https://user@example.com/")).toBeNull();
  });

  test("rejects empty hosts and control characters", () => {
    expect(parseExternalUrl("https://")).toBeNull();
    expect(parseExternalUrl("https://example.com/\u001f")).toBeNull();
    expect(parseExternalUrl("")).toBeNull();
  });

  test("rejects URLs past the length cap", () => {
    const long = `https://example.com/${"a".repeat(MAX_URL_LENGTH)}`;
    expect(parseExternalUrl(long)).toBeNull();
  });
});
