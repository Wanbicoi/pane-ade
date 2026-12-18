import { expect, test } from "bun:test";
import { link, prefixLines, wrap } from "./markdown-format.ts";

test("wrap bolds the selection, then unwraps it", () => {
  const bold = wrap({ text: "a word b", start: 2, end: 6 }, "**", "**", "bold");
  expect(bold).toEqual({ text: "a **word** b", start: 4, end: 8 });
  expect(wrap(bold, "**", "**", "bold")).toEqual({ text: "a word b", start: 2, end: 6 });
});

test("wrap with no selection inserts the placeholder selected", () => {
  expect(wrap({ text: "", start: 0, end: 0 }, "`", "`", "code")).toEqual({
    text: "`code`",
    start: 1,
    end: 5,
  });
});

test("prefixLines toggles a prefix on every selected line", () => {
  const on = prefixLines({ text: "x\none\ntwo\ny", start: 3, end: 9 }, "- ");
  expect(on.text).toBe("x\n- one\n- two\ny");
  expect(prefixLines({ ...on }, "- ").text).toBe("x\none\ntwo\ny");
});

test("link leaves the address selected", () => {
  const next = link({ text: "see docs", start: 4, end: 8 });
  expect(next.text).toBe("see [docs](https://)");
  expect(next.text.slice(next.start, next.end)).toBe("https://");
});

test("italic on bold text adds a marker instead of unwrapping bold", () => {
  const next = wrap({ text: "**hi**", start: 2, end: 4 }, "*", "*", "italic");
  expect(next.text).toBe("***hi***");
});

import { continueList, fence, insertBlock } from "./markdown-format.ts";

test("Enter continues bullets, numbers and tasks, and ends the list on an empty item", () => {
  expect(continueList({ text: "- a", start: 3, end: 3 })?.text).toBe("- a\n- ");
  expect(continueList({ text: "1. a", start: 4, end: 4 })?.text).toBe("1. a\n2. ");
  expect(continueList({ text: "- [x] a", start: 7, end: 7 })?.text).toBe("- [x] a\n- [ ] ");
  expect(continueList({ text: "- a\n- ", start: 6, end: 6 })?.text).toBe("- a\n");
  expect(continueList({ text: "plain", start: 5, end: 5 })).toBeNull();
  expect(continueList({ text: "- a b", start: 3, end: 3 })).toBeNull(); // caret mid-line
});

test("fence wraps the selection in a code block", () => {
  const next = fence({ text: "x\nfoo", start: 2, end: 5 });
  expect(next.text).toBe("x\n```\nfoo\n```\n");
  expect(next.text.slice(next.start, next.end)).toBe("foo");
});

test("insertBlock adds a block on its own line and selects the pick", () => {
  const next = insertBlock({ text: "intro", start: 5, end: 5 }, "| A | B |\n| - | - |", "A");
  expect(next.text).toBe("intro\n| A | B |\n| - | - |");
  expect(next.text.slice(next.start, next.end)).toBe("A");
});
