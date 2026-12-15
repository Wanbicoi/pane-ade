/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { fuzzyScore } from "./rank.ts";

describe("fuzzyScore", () => {
  test("an empty query matches everything with a neutral score", () => {
    expect(fuzzyScore("", "anything")).toBe(0);
    expect(fuzzyScore("", "")).toBe(0);
  });

  test("an exact match scores highest", () => {
    expect(fuzzyScore("rank", "rank")).toBe(10_000);
    expect(fuzzyScore("RANK", "rank")).toBe(10_000);
  });

  test("direct substrings score positively and prefer the start of the text", () => {
    const atStart = fuzzyScore("term", "terminal.ts");
    const inMiddle = fuzzyScore("term", "my-terminal.ts");
    expect(atStart).toBeGreaterThan(0);
    expect(inMiddle).toBeGreaterThan(0);
    expect(atStart).toBeGreaterThan(inMiddle);
  });

  test("word-initial hits beat hits inside a word", () => {
    const wordInitial = fuzzyScore("pane", "agents-pane.ts");
    const insideWord = fuzzyScore("pane", "agentspane.ts");
    expect(wordInitial).toBeGreaterThan(insideWord);
  });

  test("a subsequence scores positively", () => {
    expect(fuzzyScore("tscfg", "tsconfig.json")).toBeGreaterThan(0);
    expect(fuzzyScore("tcfg", "tsconfig.json")).toBeGreaterThan(0);
  });

  test("returns -1 when the query is not a subsequence", () => {
    expect(fuzzyScore("xyz", "tsconfig.json")).toBe(-1);
    expect(fuzzyScore("cba", "abc")).toBe(-1);
  });

  test("real matches stay positive even in long haystacks", () => {
    const longPrefix = `needle${"y".repeat(3000)}`;
    const longMiddle = `${"x".repeat(2000)}needle${"y".repeat(2000)}`;
    expect(fuzzyScore("needle", longPrefix)).toBeGreaterThan(0);
    expect(fuzzyScore("needle", longMiddle)).toBeGreaterThan(0);
  });

  test("shorter texts win ties on direct matches", () => {
    expect(fuzzyScore("bc", "abc")).toBeGreaterThan(fuzzyScore("bc", "abcdefgh"));
  });
});
