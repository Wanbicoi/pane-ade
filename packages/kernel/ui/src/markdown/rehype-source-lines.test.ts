import { describe, expect, test } from "bun:test";
import { rehypeSourceLines } from "./rehype-source-lines.ts";

describe("rehypeSourceLines", () => {
  test("marks each positioned element with the line it starts on", () => {
    const tree: {
      children: {
        type: string;
        position?: { start: { line: number } };
        properties?: Record<string, unknown>;
      }[];
    } = {
      children: [
        { type: "element", position: { start: { line: 1 } }, properties: { id: "a" } },
        { type: "text", position: { start: { line: 2 } } },
        { type: "element", position: { start: { line: 6 } } },
        { type: "element" },
      ],
    };
    rehypeSourceLines()(tree);
    expect(tree.children[0]?.properties).toEqual({ id: "a", dataSourceLine: 1 });
    expect(tree.children[1]?.properties).toBeUndefined();
    expect(tree.children[2]?.properties).toEqual({ dataSourceLine: 6 });
    expect(tree.children[3]?.properties).toBeUndefined();
  });
});
