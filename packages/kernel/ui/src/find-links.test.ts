import { describe, expect, test } from "bun:test";
import { linksConfigSchema } from "@pane-ade/core";
import { setActiveClient } from "./active.ts";
import { createUiClient } from "./client.ts";
import { findLinkAt, findLinksIn } from "./find-links.ts";
import { seedClientState } from "./seed-store.ts";

function config(...patterns: Record<string, unknown>[]) {
  return linksConfigSchema.parse({
    patterns: patterns.map((entry) => ({ panes: ["terminal"], command: "test.run", ...entry })),
  }).patterns;
}

const TICKET = config({ pattern: "[A-Z]{2,}-\\d+", args: { query: "$text", autoOpen: true } });

function texts(text: string, pane: string, patterns = TICKET): string[] {
  return findLinksIn(text, pane, patterns).map((link) => link.text);
}

describe("findLinksIn", () => {
  test("finds nothing without patterns: no link is built in", () => {
    expect(texts("see https://a.dev/x and src/app.ts:4", "terminal", [])).toEqual([]);
  });

  test("a pattern links only the panes it lists", () => {
    expect(texts("fix PROJ-12 now", "terminal")).toEqual(["PROJ-12"]);
    expect(texts("fix PROJ-12 now", "editor")).toEqual([]);
  });

  test("a link carries the command and the args with $text replaced", () => {
    const [link] = findLinksIn("fix PROJ-12 now", "terminal", TICKET);
    expect(link).toEqual({
      from: 4,
      to: 11,
      text: "PROJ-12",
      command: "test.run",
      placement: "tab",
      args: { query: "PROJ-12", autoOpen: true },
    });
  });

  test("a link carries its pattern's placement", () => {
    const patterns = config({ pattern: "x+", placement: "tab" });
    expect(findLinksIn("xx", "terminal", patterns)[0]?.placement).toBe("tab");
  });

  test("every $text inside a string value is replaced, other values are kept", () => {
    const patterns = config({ pattern: "x+", args: { a: "$text", b: "pre $text/$text", c: 1 } });
    expect(findLinksIn("xx", "terminal", patterns)[0]?.args).toEqual({
      a: "xx",
      b: "pre xx/xx",
      c: 1,
    });
  });

  test("the first capture group is the text acted on and the match is the span", () => {
    const patterns = config({ pattern: "\\[[^\\]]*\\]\\((https?://[^)]+)\\)" });
    const [link] = findLinksIn("see [docs](https://a.dev/) ok", "terminal", patterns);
    expect(link).toMatchObject({ from: 4, to: 26, text: "https://a.dev/" });
  });

  test("an earlier pattern wins an overlap, and empty matches are ignored", () => {
    const patterns = config(
      { pattern: "PROJ-\\d+", command: "first.run" },
      { pattern: "[A-Z]+-1" },
      { pattern: "x*" },
    );
    const found = findLinksIn("PROJ-12", "terminal", patterns);
    expect(found).toHaveLength(1);
    expect(found[0]?.command).toBe("first.run");
  });
});

describe("findLinkAt", () => {
  test("covers a link from its first character to just after its last, and nothing beyond", () => {
    setActiveClient(createUiClient());
    seedClientState({
      config: {
        keymap: { leader: "ctrl+b", timeoutMs: 1000, bindings: {} },
        sections: {
          links: {
            patterns: [{ pattern: "https://\\S+", panes: ["editor"], command: "web.openLink" }],
          },
        },
      },
    });
    const text = "go https://a.dev/x now";
    expect(findLinkAt(text, "editor", 2)).toBeNull();
    expect(findLinkAt(text, "editor", 3)?.text).toBe("https://a.dev/x");
    expect(findLinkAt(text, "editor", 18)?.text).toBe("https://a.dev/x");
    expect(findLinkAt(text, "editor", 19)).toBeNull();
  });
});
