import { describe, expect, test } from "bun:test";
import { parseWithSchema } from "@pane-ade/sdk";
import { markdownPaneDefinition } from "./markdown.ts";

const parseMarkdownPaneConfig = (raw: unknown) =>
  parseWithSchema(markdownPaneDefinition.configSchema, raw);

describe("parseMarkdownPaneConfig", () => {
  test("accepts an empty config", () => {
    expect(parseMarkdownPaneConfig({})).toEqual({});
  });

  test("accepts a string path or null", () => {
    expect(parseMarkdownPaneConfig({ path: "/repo/README.md" })).toEqual({
      path: "/repo/README.md",
    });
    expect(parseMarkdownPaneConfig({ path: null })).toEqual({ path: null });
  });

  test("rejects invalid values", () => {
    expect(parseMarkdownPaneConfig(null)).toBeNull();
    expect(parseMarkdownPaneConfig([])).toBeNull();
    expect(parseMarkdownPaneConfig({ path: 42 })).toBeNull();
  });

  test("falls back to defaults for an invalid config", () => {
    expect(parseWithSchema(markdownPaneDefinition.configSchema, { path: 42 })).toBeNull();
    expect(markdownPaneDefinition.defaultConfig).toEqual({});
  });
});
