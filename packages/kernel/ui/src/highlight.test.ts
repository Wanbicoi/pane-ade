import { describe, expect, test } from "bun:test";
import { highlightLines } from "./highlight.ts";

describe("highlightLines", () => {
  test("classes keywords, strings and numbers and keeps the text whole", async () => {
    const source = 'const a = "hi";\nlet n = 42;';
    const lines = await highlightLines("a.ts", source);
    expect(lines).not.toBeUndefined();
    expect(lines?.map((runs) => runs.map((run) => run.text).join("")).join("\n")).toBe(source);
    const tokens = lines?.flat().filter((run) => run.token);
    expect(tokens?.find((run) => run.text === "const")?.token).toBe("keyword");
    expect(tokens?.find((run) => run.text === '"hi"')?.token).toBe("string");
    expect(tokens?.find((run) => run.text === "42")?.token).toBe("number");
  });

  test("carries a block comment across lines", async () => {
    const lines = await highlightLines("a.ts", "/* one\ntwo */\nx");
    expect(lines?.[0]).toEqual([{ text: "/* one", token: "comment" }]);
    expect(lines?.[1]?.[0]).toEqual({ text: "two */", token: "comment" });
  });

  test("keeps blank lines", async () => {
    const lines = await highlightLines("a.ts", "a\n\nb");
    expect(lines?.length).toBe(3);
    expect(lines?.[1]).toEqual([]);
  });

  test("is null for a file with no grammar and for oversized text", async () => {
    expect(await highlightLines("notes.zzz", "x")).toBeUndefined();
    expect(await highlightLines("a.ts", "x".repeat(200_001))).toBeUndefined();
  });
});
