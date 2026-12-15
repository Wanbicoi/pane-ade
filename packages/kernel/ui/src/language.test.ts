import { describe, expect, test } from "bun:test";
import { loadLanguage } from "./language.ts";

const supported = [
  "main.js",
  "main.tsx",
  "data.json",
  "readme.md",
  "theme.css",
  "page.html",
  "config.yaml",
  "script.py",
  "main.go",
  "Dockerfile",
  "flake.nix",
];

describe("loadLanguage", () => {
  test.each(supported)("loads a grammar for %s", async (path) => {
    const pending = loadLanguage(path);
    expect(pending).not.toBeNull();
    const extension = await pending;
    expect(extension).toBeTruthy();
    if (Array.isArray(extension)) expect(extension.length).toBeGreaterThan(0);
  });

  test("returns null for files without a registered language", () => {
    expect(loadLanguage("notes.zzz")).toBeNull();
    expect(loadLanguage("LICENSE")).toBeNull();
    expect(loadLanguage(null)).toBeNull();
  });

  test("matches extensions case-insensitively", async () => {
    const pending = loadLanguage("THEME.CSS");
    expect(pending).not.toBeNull();
    expect(await pending).toBeTruthy();
  });

  test("reuses the cached grammar for the same language", async () => {
    expect(await loadLanguage("a.css")).toBe(await loadLanguage("b.css"));
  });
});
