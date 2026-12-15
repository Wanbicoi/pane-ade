import { describe, expect, test } from "bun:test";
import { normalize } from "pathe";
import { isAbsoluteWirePath, relativeInside, resolveWirePath } from "./wire-path.ts";

describe("resolveWirePath", () => {
  test("collapses dot segments and keeps a drive", () => {
    expect(resolveWirePath("/", "/w//src/./a/../b.ts")).toBe("/w/src/b.ts");
    expect(resolveWirePath("/", "/a/b/../../../c")).toBe("/c");
    expect(resolveWirePath("C:/Users/me", "../you/./x.ts")).toBe("C:/Users/you/x.ts");
    expect(resolveWirePath("/w", "C:/x/../y")).toBe("C:/y");
  });

  test("drops a trailing slash except on a root", () => {
    expect(resolveWirePath("/w", "a/b/")).toBe("/w/a/b");
    expect(resolveWirePath("/w", "/")).toBe("/");
    expect(resolveWirePath("/w", "C:/")).toBe("C:/");
  });

  test("reads a backslash as a separator only after a drive or a UNC prefix", () => {
    expect(resolveWirePath("/", "C:\\Users\\me\\x.ts")).toBe("C:/Users/me/x.ts");
    expect(resolveWirePath("/", "\\\\srv\\share\\a")).toBe("//srv/share/a");
    expect(resolveWirePath("/", "\\\\?\\C:\\a\\b")).toBe("//?/C:/a/b");
    expect(resolveWirePath("/", "//srv/share/../a")).toBe("//srv/a");
  });

  test("keeps a backslash in a name that has no drive or UNC prefix", () => {
    expect(resolveWirePath("/", "/w/a\\b")).toBe("/w/a\\b");
    expect(resolveWirePath("/w", "a\\b/../c\\d")).toBe("/w/c\\d");
  });

  test("pathe reads a backslash as a separator, so a Linux name with one is not supported there", () => {
    expect(normalize("/w/a\\b")).toBe("/w/a/b");
  });
});

describe("isAbsoluteWirePath", () => {
  test("a path is absolute from a slash, a drive or a UNC prefix", () => {
    expect(isAbsoluteWirePath("/a")).toBe(true);
    expect(isAbsoluteWirePath("C:/a")).toBe(true);
    expect(isAbsoluteWirePath("C:\\a")).toBe(true);
    expect(isAbsoluteWirePath("\\\\srv\\share")).toBe(true);
    expect(isAbsoluteWirePath("//srv/share")).toBe(true);
    expect(isAbsoluteWirePath("a/b")).toBe(false);
    expect(isAbsoluteWirePath("C:a")).toBe(false);
  });

  test("a leading backslash with no drive is a name", () => {
    expect(isAbsoluteWirePath("\\a")).toBe(false);
  });
});

describe("relativeInside", () => {
  test("names what is below the root, and the root itself as empty", () => {
    expect(relativeInside("/w", "/w")).toBe("");
    expect(relativeInside("/w", "/w/a/b")).toBe("a/b");
    expect(relativeInside("/w", "/w/../x")).toBeUndefined();
    expect(relativeInside("/w", "/wx")).toBeUndefined();
    expect(relativeInside("/", "/a")).toBe("a");
  });

  test("a drive or UNC path ignores case, as NTFS does", () => {
    expect(relativeInside("C:/Foo", "c:/foo/Bar")).toBe("Bar");
    expect(relativeInside("c:\\foo", "C:/FOO")).toBe("");
    expect(relativeInside("C:/Foo", "D:/Foo")).toBeUndefined();
    expect(relativeInside("//SRV/Share", "//srv/share/a")).toBe("a");
    expect(relativeInside("//srv/share", "//srv/other")).toBeUndefined();
  });

  test("any other path keeps its case and its backslashes", () => {
    expect(relativeInside("/Foo", "/foo/a")).toBeUndefined();
    expect(relativeInside("/w", "/w/a\\b")).toBe("a\\b");
  });
});
