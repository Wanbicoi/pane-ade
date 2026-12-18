import { describe, expect, test } from "bun:test";
import { fitHeight, lineHeightOf } from "./textarea-fit.ts";

const box = { padding: 8, border: 2, lineHeight: 20, borderBox: true };

describe("fitHeight", () => {
  test("sizes a border-box textarea to its content plus the border", () => {
    // scrollHeight counts content and padding (2 lines + 8), not the border.
    expect(fitHeight({ ...box, scrollHeight: 48 })).toBe(50);
  });

  test("sizes a content-box textarea to its content without the padding", () => {
    expect(fitHeight({ ...box, borderBox: false, scrollHeight: 48 })).toBe(40);
  });

  test("stops at maxRows lines, then the box scrolls", () => {
    const tall = { ...box, scrollHeight: 20 * 25 + 8, maxRows: 10 };
    // 10 lines + padding + border.
    expect(fitHeight(tall)).toBe(210);
    expect(fitHeight({ ...tall, borderBox: false })).toBe(200);
  });

  test("a short text stays under the ceiling", () => {
    expect(fitHeight({ ...box, scrollHeight: 28, maxRows: 10 })).toBe(30);
  });

  test("has no ceiling without maxRows", () => {
    expect(fitHeight({ ...box, scrollHeight: 5008 })).toBe(5010);
  });
});

describe("lineHeightOf", () => {
  test("reads a pixel line height", () => {
    expect(lineHeightOf({ lineHeight: "21px", fontSize: "14px" })).toBe(21);
  });

  test("falls back to 1.2 times the font for `normal`", () => {
    expect(lineHeightOf({ lineHeight: "normal", fontSize: "10px" })).toBe(12);
  });
});
