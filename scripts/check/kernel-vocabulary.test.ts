import { describe, expect, test } from "bun:test";
import ts from "typescript";
import {
  collectLiterals,
  configAccessHits,
  configKeysFromSource,
  endpointOf,
  isConstructedPaneLiteral,
  vocabularyFromSource,
} from "./kernel-vocabulary.ts";

function parse(text: string, file = "fixture.ts"): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function values(source: ts.SourceFile): string[] {
  return collectLiterals(source).map((hit) => hit.value);
}

describe("endpointOf", () => {
  test("strips query strings and fragments", () => {
    expect(endpointOf("/api/search/files?q=x")).toBe("/api/search/files");
    expect(endpointOf("/api/file#top")).toBe("/api/file");
    expect(endpointOf("/api/config")).toBe("/api/config");
  });

  test("ignores non-API literals", () => {
    expect(endpointOf("search.open")).toBeNull();
    expect(endpointOf("/apiary")).toBeNull();
  });
});

describe("isConstructedPaneLiteral", () => {
  test("flags a pane id used as a command prefix", () => {
    const terms = new Set(["search", "editor"]);
    expect(isConstructedPaneLiteral("search.", terms)).toBe(true);
    expect(isConstructedPaneLiteral("editor.", terms)).toBe(true);
  });

  test("ignores complete literals and kernel prefixes", () => {
    const terms = new Set(["search"]);
    expect(isConstructedPaneLiteral("search.open", terms)).toBe(false);
    expect(isConstructedPaneLiteral("pane.", terms)).toBe(false);
    expect(isConstructedPaneLiteral("unrelated.", terms)).toBe(false);
  });
});

describe("collectLiterals", () => {
  test("finds plain and template literal endpoints", () => {
    const source = parse(
      [
        'const a = "/api/search/files";',
        "const b = `/api/file?path=$" + "{path}`;",
        'const c = "search.open";',
      ].join("\n"),
    );
    expect(values(source)).toContain("/api/search/files");
    expect(values(source)).toContain("/api/file?path=");
    expect(values(source)).toContain("search.open");
  });

  test("ignores comments and identifiers", () => {
    const source = parse(
      [
        '// e.g. "terminal" in a comment',
        "function searchFiles() { return 1; }",
        'const value = "unrelated";',
      ].join("\n"),
    );
    expect(values(source)).toEqual(["unrelated"]);
  });

  test("ignores titles, labels, and keywords", () => {
    const source = parse(
      'const c = { title: "search", keywords: ["editor"], description: "terminal" };',
    );
    expect(values(source)).toEqual([]);
  });

  test("ignores DB table names and type-position literals", () => {
    const source = parse(
      [
        'db.selectFrom("panes");',
        'db.schema.createTable("panes");',
        'type Row = DB["panes"];',
        'const label = "panes";',
      ].join("\n"),
    );
    expect(values(source)).toEqual(["panes"]);
  });
});

describe("vocabularyFromSource", () => {
  test("extracts pane ids, pane types, commands, and config keys, but not command references", () => {
    const source = parse(
      [
        "const manifest = { id: 'search', commands: [{ id: 'search.open' }] };",
        "const pane = emptyPaneDefinition('search');",
        "const typed = { type: 'editor' };",
        "const section = { key: 'terminal' };",
        "const reference = { command: 'pane.newEditor' };",
      ].join("\n"),
    );
    expect(vocabularyFromSource(source).sort()).toEqual(
      ["editor", "search", "search.open", "terminal"].sort(),
    );
  });

  test("ignores values on unrelated property names", () => {
    const source = parse("const x = { label: 'search', title: 'editor', version: '0.1.0' };");
    expect(vocabularyFromSource(source)).toEqual([]);
  });
});

describe("configKeysFromSource", () => {
  test("extracts section keys only", () => {
    const source = parse(
      "const a = { key: 'search' }; const b = { id: 'editor' }; const c = { key: 'terminal' };",
    );
    expect(configKeysFromSource(source).sort()).toEqual(["search", "terminal"]);
  });
});

describe("configAccessHits", () => {
  test("finds dot and bracket access on config and sections", () => {
    const source = parse(
      [
        "const a = state.config?.search.openFiles;",
        "const b = config['terminal'].shell;",
        "const c = sections.search;",
        "const d = themeConfig;",
      ].join("\n"),
    );
    expect(configAccessHits(source).map((hit) => hit.value)).toEqual([
      "search",
      "terminal",
      "search",
    ]);
  });

  test("finds config destructuring", () => {
    const source = parse(
      "const { search, terminal: shell } = state.config; const { editor } = sections;",
    );
    expect(configAccessHits(source).map((hit) => hit.value)).toEqual([
      "search",
      "terminal",
      "editor",
    ]);
  });

  test("ignores unrelated property access", () => {
    const source = parse("const a = obj.search; const b = state.panes;");
    expect(configAccessHits(source)).toEqual([]);
  });
});
