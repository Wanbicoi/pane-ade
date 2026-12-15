/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { Pane } from "@pane-ade/sdk";
import { createTestRuntime } from "@pane-ade/ui/test-support";
import { webFileOpener, webHtmlOpener, webOpener } from "./open-link.ts";

function webPane(url: string | null): Pane {
  return {
    id: "p_web",
    surfaceId: "w1",
    type: "web",
    config: { url },
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

function spec(url: string) {
  return webOpener.open({ kind: "url", url }, { target: { kind: "url", url } });
}

describe("webOpener", () => {
  test("claims url targets only", () => {
    expect(webOpener.kinds).toEqual(["url"]);
  });

  test("asks for a web pane showing the url", () => {
    expect(spec("https://example.com/doc")).toMatchObject({
      type: "web",
      config: { url: "https://example.com/doc" },
    });
  });

  test("recognizes a pane that shows the same url, and no other", () => {
    const { isSame } = spec("https://example.com/");
    expect(isSame?.(webPane("https://example.com/"))).toBe(true);
    expect(isSame?.(webPane("https://example.com/other"))).toBe(false);
    expect(isSame?.(webPane(null))).toBe(false);
  });

  test("never retargets a web pane in place", () => {
    expect(spec("https://example.com/").canReplace?.(webPane("https://a.dev/"))).toBe(false);
  });

  test("refuses a file target", () => {
    expect(() =>
      webOpener.open(
        { kind: "file", path: "/w/a.ts", workspaceId: "w1" },
        { target: { kind: "file", path: "/w/a.ts" } },
      ),
    ).toThrow("the web pane opens URLs");
  });
});

describe("webFileOpener", () => {
  test("claims file targets for the web view only", () => {
    expect(webFileOpener.kinds).toEqual(["file"]);
    expect(webFileOpener.view).toBe("web");
  });

  test("serves the file through the file route on the page's origin", () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", {
      value: { location: { origin: "http://localhost:5173" } },
      configurable: true,
    });
    try {
      const url = "http://localhost:5173/api/file?workspace=w1&path=%2Fsrv%2Fa+b%2Freport.html";
      const target = { kind: "file", path: "/srv/a b/report.html", workspaceId: "w1" } as const;
      const open = webFileOpener.open(target, { target });
      expect(open).toMatchObject({ type: "web", config: { url } });
      expect(open.isSame?.(webPane(url))).toBe(true);
      expect(open.isSame?.(webPane(null))).toBe(false);
    } finally {
      if (original) Object.defineProperty(globalThis, "window", original);
      else Reflect.deleteProperty(globalThis, "window");
    }
  });

  test("a file outside every workspace is read from the host of the workspace that asked", () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", {
      value: { location: { origin: "http://localhost:5173" } },
      configurable: true,
    });
    const runtime = createTestRuntime([]);
    try {
      const target = { kind: "file", path: "/tmp/report.html" } as const;
      const open = webFileOpener.open(target, { target, from: { workspaceId: "w2" } });
      expect(open).toMatchObject({
        config: { url: "http://localhost:5173/api/file?workspace=w2&path=%2Ftmp%2Freport.html" },
      });
    } finally {
      runtime.disposeAll();
      if (original) Object.defineProperty(globalThis, "window", original);
      else Reflect.deleteProperty(globalThis, "window");
    }
  });
});

describe("webHtmlOpener", () => {
  const accepts = (path: string) => {
    const target = { kind: "file", path } as const;
    return webHtmlOpener.match?.(target, { target });
  };

  test("claims a plain open of an html file, whatever its case", () => {
    expect(webHtmlOpener.view).toBeUndefined();
    expect(accepts("/srv/a/report.html")).toBe(true);
    expect(accepts("/srv/a/old.HTM")).toBe(true);
  });

  test("leaves other files and url targets alone", () => {
    expect(accepts("/srv/a/notes.txt")).toBe(false);
    expect(accepts("/srv/a/page.html.bak")).toBe(false);
    const target = { kind: "url", url: "https://example.com/a.html" } as const;
    expect(webHtmlOpener.match?.(target, { target })).toBe(false);
  });
});
