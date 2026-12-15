import { describe, expect, test } from "bun:test";
import { adfToMarkdown } from "./adf.ts";

const doc = (...content: unknown[]) => ({ version: 1, type: "doc", content });
const para = (...content: unknown[]) => ({ type: "paragraph", content });
const text = (value: string, marks?: unknown[]) => ({
  type: "text",
  text: value,
  ...(marks ? { marks } : {}),
});

describe("adfToMarkdown", () => {
  test("keeps headings, marks, links and code", () => {
    const out = adfToMarkdown(
      doc(
        { type: "heading", attrs: { level: 2 }, content: [text("PROBLEM")] },
        para(
          text("Steps", [{ type: "strong" }]),
          text(" run "),
          text("sql", [{ type: "code" }]),
          text(" see "),
          text("docs", [{ type: "link", attrs: { href: "https://example.com" } }]),
        ),
      ),
    );
    expect(out).toBe("## PROBLEM\n\n**Steps** run `sql` see [docs](https://example.com)");
  });

  test("keeps bullet and ordered lists, and a code block with its language", () => {
    const out = adfToMarkdown(
      doc(
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [para(text("one"))] }],
        },
        {
          type: "orderedList",
          content: [{ type: "listItem", content: [para(text("first"))] }],
        },
        { type: "codeBlock", attrs: { language: "sql" }, content: [text("select 1;")] },
      ),
    );
    expect(out).toContain("* one");
    expect(out).toContain("1. first");
    expect(out).toContain("```sql\nselect 1;\n```");
  });

  test("keeps tables as GFM tables", () => {
    const out = adfToMarkdown(
      doc({
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [{ type: "tableHeader", content: [para(text("Key"))] }],
          },
          {
            type: "tableRow",
            content: [{ type: "tableCell", content: [para(text("SJS-1"))] }],
          },
        ],
      }),
    );
    expect(out).toContain("| Key");
    expect(out).toContain("| SJS-1 |");
  });

  test("writes a mention once, with its @", () => {
    const out = adfToMarkdown(
      doc(para({ type: "mention", attrs: { id: "1", text: "@Troy Hoang" } })),
    );
    expect(out).toBe("@Troy Hoang");
  });

  test("keeps a status and an unknown node as their text, inline and in blocks", () => {
    const out = adfToMarkdown(
      doc(para(text("state "), { type: "status", attrs: { text: "IN PROGRESS" } }), {
        type: "someFutureNode",
        content: [text("kept as text")],
      }),
    );
    expect(out).toContain("state IN PROGRESS");
    expect(out).toContain("kept as text");
  });

  test("wraps a loose inline card in a paragraph, so it does not join the block before it", () => {
    const out = adfToMarkdown(
      doc(
        { type: "heading", attrs: { level: 3 }, content: [text("Title")] },
        { type: "inlineCard", attrs: { url: "https://jira.example/browse/X-1" } },
      ),
    );
    expect(out).toBe("### Title\n\n<https://jira.example/browse/X-1>");
  });

  test("places an image under the first paragraph that names its file", () => {
    const out = adfToMarkdown(
      doc(
        para(text("01_overview.png: the grid")),
        para(text("01_overview.png again")),
        para(text("no image here")),
      ),
      [{ id: "308566", filename: "01_overview.png" }],
    );
    expect(out).toBe(
      "01_overview.png: the grid\n\n![01_overview.png](attachment/308566)\n\n01_overview.png again\n\nno image here",
    );
  });

  test("places an embedded image or video where its media node is, by the file name it carries", () => {
    const media = (alt: string) => ({
      type: "mediaSingle",
      attrs: { layout: "align-start" },
      content: [
        { type: "media", attrs: { type: "file", id: "8131ec91-uuid", alt, collection: "c" } },
      ],
    });
    const out = adfToMarkdown(
      doc(para(text("Before")), media("Forbidden.mp4"), para(text("After")), media("unknown.png")),
      [{ id: "304037", filename: "Forbidden.mp4" }],
    );
    expect(out).toBe("Before\n\n![Forbidden.mp4](attachment/304037)\n\nAfter");
  });

  test("an attachment placed by its media node is not placed again by a paragraph naming it", () => {
    const out = adfToMarkdown(
      doc(
        {
          type: "mediaSingle",
          content: [{ type: "media", attrs: { type: "file", id: "u", alt: "a.png" } }],
        },
        para(text("see a.png")),
      ),
      [{ id: "7", filename: "a.png" }],
    );
    expect(out).toBe("![a.png](attachment/7)\n\nsee a.png");
  });

  test("leaves out an image that no paragraph names", () => {
    const out = adfToMarkdown(doc(para(text("text"))), [{ id: "1", filename: "missing.png" }]);
    expect(out).toBe("text");
  });

  test("gives an empty string for a missing or non-document description", () => {
    expect(adfToMarkdown(null)).toBe("");
    expect(adfToMarkdown(undefined)).toBe("");
    expect(adfToMarkdown("plain")).toBe("");
    expect(adfToMarkdown({ type: "paragraph" })).toBe("");
  });
});
