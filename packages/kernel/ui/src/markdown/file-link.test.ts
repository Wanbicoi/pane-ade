import { describe, expect, test } from "bun:test";
import { parseFileLink } from "./file-link.ts";

describe("parseFileLink", () => {
  test("keeps relative paths relative", () => {
    expect(parseFileLink("./src/settings.ts")).toEqual({ path: "./src/settings.ts" });
    expect(parseFileLink("../lib/util.ts")).toEqual({ path: "../lib/util.ts" });
    expect(parseFileLink("src/app/main.ts")).toEqual({ path: "src/app/main.ts" });
  });

  test("reads line and column suffixes", () => {
    expect(parseFileLink("src/app/main.ts:42")).toEqual({
      path: "src/app/main.ts",
      line: 42,
    });
    expect(parseFileLink("src/app/main.ts:42:7")).toEqual({
      path: "src/app/main.ts",
      line: 42,
      col: 7,
    });
  });

  test("splits the anchor before decoding", () => {
    expect(parseFileLink("./README.md#usage")).toEqual({
      path: "./README.md",
      anchor: "usage",
    });
    expect(parseFileLink("./a%23b.md")).toEqual({ path: "./a#b.md" });
  });

  test("decodes percent escapes", () => {
    expect(parseFileLink("./my%20file.ts")).toEqual({ path: "./my file.ts" });
    expect(parseFileLink("%2E%2E/secret")).toEqual({ path: "../secret" });
  });

  test("keeps a malformed percent escape literal", () => {
    expect(parseFileLink("./100%.ts")).toEqual({ path: "./100%.ts" });
  });

  test("reads drive paths with either separator, and their line suffix", () => {
    expect(parseFileLink("C:\\repo\\src\\a.ts:12")).toEqual({
      path: "C:/repo/src/a.ts",
      line: 12,
    });
    expect(parseFileLink("C:/repo/b.ts:3:4")).toEqual({ path: "C:/repo/b.ts", line: 3, col: 4 });
    expect(parseFileLink("c:\\x\\README.md#usage")).toEqual({
      path: "c:/x/README.md",
      anchor: "usage",
    });
  });

  test("ignores non-file references", () => {
    expect(parseFileLink("")).toBeNull();
    expect(parseFileLink("#usage")).toBeNull();
    expect(parseFileLink("https://example.com/a/b")).toBeNull();
    expect(parseFileLink("//cdn.example.com/a.js")).toBeNull();
    expect(parseFileLink("mailto:someone@example.com")).toBeNull();
    expect(parseFileLink("file:///tmp/a.ts")).toBeNull();
    expect(parseFileLink("C:")).toBeNull();
    expect(parseFileLink("C:\\")).toBeNull();
    expect(parseFileLink("..\\a.ts")).toBeNull();
    expect(parseFileLink("src\\a.ts:3")).toBeNull();
  });
});
