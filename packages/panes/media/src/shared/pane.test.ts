import { describe, expect, test } from "bun:test";
import { parsePaneConfig, parseWithSchema } from "@pane-ade/sdk";
import { imagePaneDefinition, mediaRefOf } from "./pane.ts";

const parseMediaPaneConfig = (raw: unknown) =>
  parseWithSchema(imagePaneDefinition.configSchema, raw);

describe("parseMediaPaneConfig", () => {
  test("accepts an empty config and a path", () => {
    expect(parseMediaPaneConfig({})).toEqual({});
    expect(parseMediaPaneConfig({ path: "/a/b.png" })).toEqual({ path: "/a/b.png" });
    expect(parseMediaPaneConfig({ path: null })).toEqual({ path: null });
  });

  test("rejects malformed configs", () => {
    expect(parseMediaPaneConfig(null)).toBeNull();
    expect(parseMediaPaneConfig("x")).toBeNull();
    expect(parseMediaPaneConfig([])).toBeNull();
    expect(parseMediaPaneConfig({ path: 3 })).toBeNull();
  });
});

describe("a URL source", () => {
  test("accepts an http(s) URL or a path on this server, with a name", () => {
    expect(parseMediaPaneConfig({ url: "https://x.test/a.mp4", name: "Demo" })).toEqual({
      url: "https://x.test/a.mp4",
      name: "Demo",
    });
    expect(parseMediaPaneConfig({ url: "/api/user-panes/jira/http/attachment/1" })).not.toBeNull();
  });

  test("refuses any other scheme or a protocol-relative URL", () => {
    expect(parseMediaPaneConfig({ url: "javascript:alert(1)" })).toBeNull();
    expect(parseMediaPaneConfig({ url: "//evil.test/a.png" })).toBeNull();
    expect(parseMediaPaneConfig({ url: "/\\evil.test/a.png" })).toBeNull();
  });

  test("a file path wins over a URL", () => {
    expect(mediaRefOf({ path: "/a/b.png", url: "/x/y.png" })).toEqual({
      kind: "file",
      path: "/a/b.png",
    });
  });

  test("a URL without a name is named by its last segment", () => {
    expect(mediaRefOf({ url: "/files/clip%20one.mp4?v=2" })).toEqual({
      kind: "url",
      url: "/files/clip%20one.mp4?v=2",
      name: "clip one.mp4",
    });
  });

  test("a URL shows the name it is given", () => {
    expect(mediaRefOf({ url: "/x/7", name: "screen.png" })).toMatchObject({ name: "screen.png" });
  });

  test("an empty path or URL names no source", () => {
    expect(mediaRefOf({})).toBeNull();
    expect(mediaRefOf({ path: "", url: "" })).toBeNull();
  });
});

describe("parsePaneConfig for a media pane", () => {
  test("reads a persisted path", () => {
    expect(parsePaneConfig(imagePaneDefinition, { path: "/a/b.png" })).toEqual({
      path: "/a/b.png",
    });
  });

  test("falls back to the empty default when the stored config is invalid", () => {
    expect(parsePaneConfig(imagePaneDefinition, { path: 3 })).toEqual({});
    expect(parsePaneConfig(imagePaneDefinition, null)).toEqual({});
    expect(parsePaneConfig(imagePaneDefinition, "not json")).toEqual({});
  });
});
