import { describe, expect, test } from "bun:test";
import { parsePaneConfig, parseWithSchema } from "@pane-ade/sdk";
import { webPaneDefinition } from "./pane.ts";

const parseWebPaneConfig = (raw: unknown) => parseWithSchema(webPaneDefinition.configSchema, raw);

describe("parseWebPaneConfig", () => {
  test("defaults to an empty URL", () => {
    expect(parseWebPaneConfig({})).toEqual({ url: null });
    expect(parseWebPaneConfig({ url: null })).toEqual({ url: null });
  });

  test("normalizes an http(s) URL", () => {
    expect(parseWebPaneConfig({ url: "https://Example.COM/a" })).toEqual({
      url: "https://example.com/a",
    });
  });

  test("rejects non-http schemes and malformed values", () => {
    expect(parseWebPaneConfig({ url: "javascript:alert(1)" })).toBeNull();
    expect(parseWebPaneConfig({ url: "mailto:someone@example.com" })).toBeNull();
    expect(parseWebPaneConfig({ url: "https://user:pass@example.com" })).toBeNull();
    expect(parseWebPaneConfig({ url: 42 })).toBeNull();
    expect(parseWebPaneConfig(null)).toBeNull();
    expect(parseWebPaneConfig([])).toBeNull();
  });
});

describe("webPaneDefinition", () => {
  test("uses an empty URL as the default config", () => {
    expect(webPaneDefinition.defaultConfig).toEqual({ url: null });
    expect(webPaneDefinition.type).toBe("web");
  });
});

describe("parsePaneConfig for a web pane", () => {
  test("reads a stored URL through the link policy", () => {
    expect(parsePaneConfig(webPaneDefinition, { url: "https://Example.COM/a" })).toEqual({
      url: "https://example.com/a",
    });
  });

  test("falls back to no URL when the stored config is invalid", () => {
    expect(parsePaneConfig(webPaneDefinition, { url: "javascript:alert(1)" })).toEqual({
      url: null,
    });
    expect(parsePaneConfig(webPaneDefinition, null)).toEqual({ url: null });
  });
});
