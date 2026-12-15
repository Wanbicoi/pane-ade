import { describe, expect, test } from "bun:test";
import { type FileTarget, normalizeAbsolutePath, resolveFileTarget } from "./file-target.ts";

const roots: { id: string; path: string }[] = [{ id: "w1", path: "/w" }];

function targetOf(raw: string): FileTarget | null {
  const match = /^(.*?)(?::(\d+))?(?::(\d+))?$/.exec(raw);
  if (!match?.[1]) return null;
  return {
    path: match[1],
    ...(match[2] ? { line: Number(match[2]) } : {}),
    ...(match[3] ? { col: Number(match[3]) } : {}),
  };
}

function resolve(raw: string, sourcePath: string | null = "/w/src/a.ts", activeWorkspaceId = "w1") {
  const target = targetOf(raw);
  if (!target) throw new Error(`not a target: ${raw}`);
  return resolveFileTarget(target, { sourcePath, roots, activeWorkspaceId });
}

describe("resolveFileTarget", () => {
  test("resolves from the source file directory, not the workspace root", () => {
    expect(resolve("./b.ts")).toMatchObject({ ok: true, absolutePath: "/w/src/b.ts" });
    expect(resolve("b.ts")).toMatchObject({ ok: true, absolutePath: "/w/src/b.ts" });
    expect(resolve("../lib/x.ts")).toMatchObject({ ok: true, absolutePath: "/w/lib/x.ts" });
  });

  test("resolves against the workspace root when the source has no path", () => {
    expect(resolve("./src/b.ts", null)).toMatchObject({
      ok: true,
      absolutePath: "/w/src/b.ts",
    });
  });

  test("resolves from the requested workspace when there is no source file", () => {
    const target = targetOf("src/b.ts:3");
    if (!target) throw new Error("not a target");
    const two = [...roots, { id: "w2", path: "/v" }];
    const context = { sourcePath: null, roots: two, activeWorkspaceId: "w1" };
    expect(resolveFileTarget(target, { ...context, workspaceId: "w2" })).toMatchObject({
      ok: true,
      absolutePath: "/v/src/b.ts",
      workspaceId: "w2",
      line: 3,
    });
    expect(resolveFileTarget(target, { ...context, workspaceId: "gone" })).toMatchObject({
      ok: true,
      workspaceId: "w1",
    });
  });

  test("a source file wins over the requested workspace", () => {
    const target = targetOf("b.ts");
    if (!target) throw new Error("not a target");
    const two = [...roots, { id: "w2", path: "/v" }];
    expect(
      resolveFileTarget(target, {
        sourcePath: "/w/src/a.ts",
        roots: two,
        activeWorkspaceId: "w2",
        workspaceId: "w2",
      }),
    ).toMatchObject({ ok: true, absolutePath: "/w/src/b.ts", workspaceId: "w1" });
  });

  test("accepts absolute workspace paths", () => {
    expect(resolve("/w/lib/x.ts")).toMatchObject({
      ok: true,
      absolutePath: "/w/lib/x.ts",
    });
  });

  test("opens a file outside every workspace, with no workspace id", () => {
    expect(resolve("/tmp/file.ts")).toEqual({ ok: true, absolutePath: "/tmp/file.ts" });
    expect(resolve("../../etc/passwd")).toEqual({ ok: true, absolutePath: "/etc/passwd" });
  });

  test("passes a ~/ path through for the server to expand, keeping its position", () => {
    expect(resolve("~/.config/a.json:3:2")).toEqual({
      ok: true,
      absolutePath: "~/.config/a.json",
      line: 3,
      col: 2,
    });
  });

  test("a ~/ path needs no workspace, and a ~/ folder is not a file", () => {
    expect(resolve("~/a.json", null, "none")).toMatchObject({ ok: true, absolutePath: "~/a.json" });
    expect(resolve("~/notes/")).toMatchObject({ ok: false, reason: "directory" });
  });

  test("a path that climbs past the roots resolves to where it lands", () => {
    expect(resolve("../../etc/passwd")).toMatchObject({
      ok: true,
      absolutePath: "/etc/passwd",
    });
  });

  test("a sibling that shares a prefix is not in the workspace", () => {
    expect(resolve("/www/a.ts")).toEqual({ ok: true, absolutePath: "/www/a.ts" });
  });

  test("names the workspace that contains the file", () => {
    expect(resolve("/w/lib/x.ts")).toMatchObject({ ok: true, workspaceId: "w1" });
  });

  test("keeps line and column", () => {
    expect(resolve("./b.ts:3:4")).toMatchObject({
      ok: true,
      absolutePath: "/w/src/b.ts",
      line: 3,
      col: 4,
    });
  });

  test("rejects directories", () => {
    expect(resolve("./components/")).toEqual({
      ok: false,
      reason: "directory",
      message: "cannot open a directory",
    });
  });

  test("lets the registered opener handle images", () => {
    expect(resolve("./logo.png")).toMatchObject({ ok: true, absolutePath: "/w/src/logo.png" });
    expect(resolve("./diagram.svg")).toMatchObject({ ok: true });
  });

  test("reports a missing workspace for a relative path with no source", () => {
    const target = targetOf("./a.ts");
    if (!target) throw new Error("expected a target");
    expect(
      resolveFileTarget(target, { sourcePath: null, roots: [], activeWorkspaceId: null }),
    ).toEqual({ ok: false, reason: "no-workspace", message: "no workspace is open" });
  });

  test("an absolute path needs no workspace", () => {
    const target = targetOf("/tmp/a.ts");
    if (!target) throw new Error("expected a target");
    expect(
      resolveFileTarget(target, { sourcePath: null, roots: [], activeWorkspaceId: null }),
    ).toEqual({ ok: true, absolutePath: "/tmp/a.ts" });
  });

  test("uses the deepest root when roots nest", () => {
    const nested: { id: string; path: string }[] = [
      { id: "outer", path: "/w" },
      { id: "inner", path: "/w/src" },
    ];
    const target = targetOf("./b.ts");
    if (!target) throw new Error("expected a target");
    expect(
      resolveFileTarget(target, {
        sourcePath: "/w/src/a.ts",
        roots: nested,
        activeWorkspaceId: "outer",
      }),
    ).toMatchObject({ ok: true, absolutePath: "/w/src/b.ts" });
  });

  test("resolves from a source file outside every root", () => {
    expect(resolve("./b.ts", "/elsewhere/a.ts")).toEqual({
      ok: true,
      absolutePath: "/elsewhere/b.ts",
    });
  });
});

describe("path helpers", () => {
  test("normalizes dot segments and repeated separators", () => {
    expect(normalizeAbsolutePath("/w//src/./a/../b.ts")).toBe("/w/src/b.ts");
    expect(normalizeAbsolutePath("/a/b/../../../c")).toBe("/c");
    expect(normalizeAbsolutePath("/")).toBe("/");
  });

  test("reads a backslash as a separator only after a drive or UNC prefix", () => {
    expect(normalizeAbsolutePath("C:\\Users\\me\\.\\a.ts")).toBe("C:/Users/me/a.ts");
    expect(normalizeAbsolutePath("\\\\srv\\share\\a")).toBe("//srv/share/a");
    expect(normalizeAbsolutePath("/w/a\\b")).toBe("/w/a\\b");
  });

  test("resolves a Linux file name with a backslash beside its source", () => {
    expect(resolve("./c\\d.ts", "/w/a\\b/x.ts")).toEqual({
      ok: true,
      absolutePath: "/w/a\\b/c\\d.ts",
      workspaceId: "w1",
    });
  });
});

describe("Windows paths", () => {
  const windows = [{ id: "w", path: "C:/Users/me/proj" }];

  test("a relative target resolves from a source on a drive", () => {
    expect(
      resolveFileTarget(
        { path: "../b.ts" },
        { sourcePath: "C:/Users/me/proj/src/a.ts", roots: windows, activeWorkspaceId: "w" },
      ),
    ).toEqual({ ok: true, absolutePath: "C:/Users/me/proj/b.ts", workspaceId: "w" });
  });

  test("a root matches its files whatever the case of the drive and the folders", () => {
    expect(
      resolveFileTarget(
        { path: "c:\\users\\ME\\proj\\a.ts" },
        { sourcePath: null, roots: windows, activeWorkspaceId: "w" },
      ),
    ).toMatchObject({ ok: true, workspaceId: "w" });
  });

  test("a root on a UNC share matches its files", () => {
    expect(
      resolveFileTarget(
        { path: "//SRV/share/a.ts" },
        { sourcePath: null, roots: [{ id: "u", path: "\\\\srv\\share" }], activeWorkspaceId: "u" },
      ),
    ).toMatchObject({ ok: true, workspaceId: "u" });
  });

  test("Linux paths stay case-sensitive", () => {
    const linux = [{ id: "w", path: "/Work" }];
    expect(
      resolveFileTarget(
        { path: "/work/a.ts" },
        { sourcePath: null, roots: linux, activeWorkspaceId: "w" },
      ),
    ).toEqual({ ok: true, absolutePath: "/work/a.ts" });
  });
});
