/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { TokenNode } from "react-diff-view";
import { patchFile } from "./patch-hunks.ts";
import { patchTokens } from "./patch-tokens.ts";

const PATCH = [
  "diff --git a/src/a.ts b/src/a.ts",
  "--- a/src/a.ts",
  "+++ b/src/a.ts",
  "@@ -1,2 +1,2 @@",
  " const kept = 1;",
  "-const answer = 41;",
  "+const answer = 42;",
  "",
].join("\n");

/** Every node in a line's token tree, depth first. */
function nodesOf(line: readonly TokenNode[] | undefined): TokenNode[] {
  return (line ?? []).flatMap((node) => [node, ...nodesOf(node.children)]);
}

describe("patchTokens", () => {
  test("marks the keyword of a line on both sides by the file's grammar", async () => {
    const tokens = await patchTokens("src/a.ts", patchFile(PATCH).hunks);

    const keyword = (line: readonly TokenNode[] | undefined) =>
      nodesOf(line).find((node) => node.type === "syntax" && node.properties?.token === "keyword");
    expect(keyword(tokens.old[0])).toBeDefined();
    expect(keyword(tokens.new[1])).toBeDefined();
  });

  test("marks the words that changed inside a changed line", async () => {
    const tokens = await patchTokens("src/a.ts", patchFile(PATCH).hunks);

    const edited = (line: readonly TokenNode[] | undefined) =>
      nodesOf(line).some((node) => node.type === "edit");
    expect(edited(tokens.new[1])).toBe(true);
    expect(edited(tokens.new[0])).toBe(false);
  });

  test("draws a file without a grammar plain, with its changed words still marked", async () => {
    const tokens = await patchTokens("notes.unknownext", patchFile(PATCH).hunks);

    const coloured = nodesOf(tokens.new[1]).some((node) => node.type === "syntax");
    expect(coloured).toBe(false);
    expect(nodesOf(tokens.new[1]).some((node) => node.type === "edit")).toBe(true);
  });
});
