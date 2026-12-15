import { describe, expect, test } from "bun:test";
import ts from "typescript";
import { paneWords, wordHits, wordsOf } from "./kernel-words.ts";

function hits(text: string, words: string[] = ["terminal", "explorer", "agent", "bar"]) {
  const source = ts.createSourceFile("fixture.ts", text, ts.ScriptTarget.Latest, true);
  return wordHits(source, new Set(words)).map((hit) => `${hit.where}:${hit.word}`);
}

describe("wordsOf", () => {
  test("splits camel case, kebab case and prose", () => {
    expect(wordsOf("useTerminalSession")).toEqual(["use", "terminal", "session"]);
    expect(wordsOf("terminal-pane")).toEqual(["terminal", "pane"]);
    expect(wordsOf("HTMLParser")).toEqual(["html", "parser"]);
  });
});

describe("paneWords", () => {
  test("keeps single words and adds the singular of a plural", () => {
    const words = paneWords(["agents", "git", "pane.new", "panes", "tasks"]);
    expect([...words].sort()).toEqual(["agent", "agents", "git"]);
  });
});

describe("wordHits", () => {
  test("flags a declared name", () => {
    expect(hits("interface TerminalSize { cols: number }")).toEqual(["identifier:terminal"]);
    expect(hits("const explorerRoot = 1;")).toEqual(["identifier:explorer"]);
  });

  test("does not flag a use of a name declared elsewhere", () => {
    expect(hits("run(explorerRoot);")).toEqual([]);
  });

  test("flags a comment", () => {
    expect(hits("// the explorer calls this\nconst a = 1;")).toEqual(["comment:explorer"]);
    expect(hits("/** An agent reads it. */\nexport const a = 1;")).toEqual(["comment:agent"]);
  });

  test("flags the text of a template literal", () => {
    expect(hits("const a = `open the explorer`;")).toEqual(["text:explorer"]);
  });

  test("a common word counts in a name but not in prose", () => {
    expect(hits("// a bar of options\nconst a = 1;", ["bar"])).toEqual([]);
    expect(hits("const barOrder = 1;", ["bar"])).toEqual(["identifier:bar"]);
  });

  test("ignores the pane tree's own annotation ids", () => {
    expect(hits("// @unit explorer.open Open the file\nconst a = 1;", ["explorer"])).toEqual([]);
  });
});
