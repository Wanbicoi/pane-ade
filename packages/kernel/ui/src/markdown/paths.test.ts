import { describe, expect, test } from "bun:test";
import { classifyMarkdownLink, resolveImageSource } from "./paths.ts";

describe("classifyMarkdownLink", () => {
  const file = "/repo/docs/README.md";

  test("classifies anchors", () => {
    expect(classifyMarkdownLink(file, "#install")).toEqual({ kind: "anchor", id: "install" });
    expect(classifyMarkdownLink(file, "#")).toEqual({ kind: "blocked" });
  });

  test("classifies external links", () => {
    expect(classifyMarkdownLink(file, "https://example.com")).toEqual({
      kind: "external",
      href: "https://example.com",
    });
    expect(classifyMarkdownLink(file, "mailto:a@example.com")).toEqual({
      kind: "external",
      href: "mailto:a@example.com",
    });
    expect(classifyMarkdownLink(file, "//example.com/x")).toEqual({
      kind: "external",
      href: "//example.com/x",
    });
  });

  test("parses file links without resolving them", () => {
    expect(classifyMarkdownLink(file, "./other.md")).toEqual({
      kind: "file",
      target: { path: "./other.md" },
      resolvable: true,
    });
    expect(classifyMarkdownLink(file, "../a.md#top")).toEqual({
      kind: "file",
      target: { path: "../a.md", anchor: "top" },
      resolvable: true,
    });
    expect(classifyMarkdownLink(file, "/repo/img/x.png")).toEqual({
      kind: "file",
      target: { path: "/repo/img/x.png" },
      resolvable: true,
    });
  });

  test("keeps queries, line, and column suffixes on the parsed target", () => {
    expect(classifyMarkdownLink(file, "./a//b.md?raw=1#install")).toEqual({
      kind: "file",
      target: { path: "./a//b.md", anchor: "install" },
      resolvable: true,
    });
    expect(classifyMarkdownLink(file, "./other.md:12:3")).toEqual({
      kind: "file",
      target: { path: "./other.md", line: 12, col: 3 },
      resolvable: true,
    });
  });

  test("decodes percent-encoded paths exactly once", () => {
    expect(classifyMarkdownLink(file, "./a%20b.md")).toEqual({
      kind: "file",
      target: { path: "./a b.md" },
      resolvable: true,
    });
    expect(classifyMarkdownLink(file, "./a%23b.md")).toEqual({
      kind: "file",
      target: { path: "./a#b.md" },
      resolvable: true,
    });
  });

  test("marks relative links unresolvable without an absolute markdown path", () => {
    expect(classifyMarkdownLink("README.md", "./other.md")).toEqual({
      kind: "file",
      target: { path: "./other.md" },
      resolvable: false,
    });
  });

  test("blocks unsafe protocols", () => {
    expect(classifyMarkdownLink(file, "javascript:alert(1)")).toEqual({ kind: "blocked" });
    expect(classifyMarkdownLink(file, "data:text/html,x")).toEqual({ kind: "blocked" });
    expect(classifyMarkdownLink(file, "file:///etc/passwd")).toEqual({ kind: "blocked" });
  });
});

describe("resolveImageSource", () => {
  const file = "/repo/docs/README.md";

  test("passes through remote images", () => {
    expect(resolveImageSource(file, "https://example.com/x.png", "w1")).toBe(
      "https://example.com/x.png",
    );
  });

  test("resolves workspace images to the file route of the workspace's host", () => {
    expect(resolveImageSource(file, "./img/x.png", "w1")).toBe(
      `/api/file?workspace=w1&path=${encodeURIComponent("/repo/docs/img/x.png")}`,
    );
    expect(resolveImageSource(file, "/repo/img/x.png", "w2")).toBe(
      `/api/file?workspace=w2&path=${encodeURIComponent("/repo/img/x.png")}`,
    );
  });

  test("shows no file image when there is no workspace to read it from", () => {
    expect(resolveImageSource(file, "./img/x.png", null)).toBeNull();
    expect(resolveImageSource(file, "https://example.com/x.png", null)).toBe(
      "https://example.com/x.png",
    );
  });

  test("keeps app data-plane urls", () => {
    expect(resolveImageSource(file, "/api/file?path=%2Ftmp%2Fx.png", "w1")).toBe(
      "/api/file?path=%2Ftmp%2Fx.png",
    );
  });

  test("drops unresolved and unsafe images", () => {
    expect(resolveImageSource("README.md", "./x.png", "w1")).toBeNull();
    expect(resolveImageSource(file, "data:image/png;base64,AAAA", "w1")).toBeNull();
  });
});

describe("paths on Windows and with a backslash", () => {
  test("a link from a markdown file on a drive resolves beside it", () => {
    expect(classifyMarkdownLink("C:/repo/README.md", "./a.md")).toMatchObject({
      resolvable: true,
    });
    expect(resolveImageSource("C:\\repo\\docs\\README.md", "../x.png", "w")).toBe(
      resolveImageSource("C:/repo/docs/README.md", "../x.png", "w"),
    );
    expect(resolveImageSource("C:/repo/docs/README.md", "../x.png", "w")).toContain(
      encodeURIComponent("C:/repo/x.png"),
    );
  });

  test("a markdown link or image to a drive path is a file, not a scheme", () => {
    expect(classifyMarkdownLink("/repo/README.md", "C:\\repo\\a.md")).toMatchObject({
      kind: "file",
      target: { path: "C:/repo/a.md" },
      resolvable: true,
    });
    expect(resolveImageSource("/repo/README.md", "C:\\repo\\x.png", "w")).toContain(
      encodeURIComponent("C:/repo/x.png"),
    );
  });

  test("a Linux file with a backslash in its name keeps it", () => {
    const resolved = resolveImageSource("/repo/a\\b/README.md", "x\\y.png", "w");
    expect(resolved).toContain(encodeURIComponent("/repo/a\\b/x\\y.png"));
  });
});
