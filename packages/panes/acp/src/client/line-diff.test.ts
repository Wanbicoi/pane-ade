import { describe, expect, test } from "bun:test";
import { changeCounts, foldUnchanged, lineDiff } from "./line-diff.ts";

const show = (before: string | null, after: string) =>
  lineDiff(before, after).map(
    (line) => `${{ same: " ", add: "+", remove: "-" }[line.op]}${line.text}`,
  );

describe("lineDiff", () => {
  test("a closing newline does not start another line, and an empty text has none", () => {
    expect(show(null, "a\nb\n")).toEqual(["+a", "+b"]);
    expect(show(null, "a\n\n")).toEqual(["+a", "+"]);
    expect(show(null, "")).toEqual([]);
  });

  test("an edit keeps the shared lines as context and marks only what changed", () => {
    expect(show("a\nb\nc", "a\nB\nc")).toEqual([" a", "-b", "+B", " c"]);
  });

  test("a new file is all added, a deleted text all removed", () => {
    expect(show(null, "x\ny\n")).toEqual(["+x", "+y"]);
    expect(show("x\ny", "")).toEqual(["-x", "-y"]);
  });

  test("an insertion and a removal in the middle are each one line", () => {
    expect(show("a\nc", "a\nb\nc")).toEqual([" a", "+b", " c"]);
    expect(show("a\nb\nc", "a\nc")).toEqual([" a", "-b", " c"]);
  });

  test("identical texts have no change", () => {
    expect(lineDiff("a\nb", "a\nb").every((line) => line.op === "same")).toBe(true);
    expect(changeCounts(lineDiff("a\nb", "a\nb"))).toEqual({ added: 0, removed: 0 });
  });

  test("the counts are the lines added and removed, not the size of both texts", () => {
    const before = Array.from({ length: 40 }, (_, n) => `line ${n}`).join("\n");
    const after = before.replace("line 20", "changed 20");
    expect(changeCounts(lineDiff(before, after))).toEqual({ added: 1, removed: 1 });
  });

  test("two texts too large to compare exactly fall back to all removed then all added", () => {
    const big = Array.from({ length: 600 }, (_, n) => `a${n}`).join("\n");
    const other = Array.from({ length: 600 }, (_, n) => `b${n}`).join("\n");
    const counts = changeCounts(lineDiff(big, other));
    expect(counts).toEqual({ added: 600, removed: 600 });
    expect(lineDiff(big, big).filter((line) => line.op === "same")).toHaveLength(0);
  });
});

describe("foldUnchanged", () => {
  const same = (count: number) => Array.from({ length: count }, (_, n) => `s${n}`).join("\n");

  test("a change in a long file keeps its neighbours and folds the rest", () => {
    const before = `${same(10)}\nold\n${same(10)}`;
    const after = `${same(10)}\nnew\n${same(10)}`;
    const shown = foldUnchanged(lineDiff(before, after), 2);
    expect(
      shown.map((line) => (line.op === "gap" ? `gap ${line.hidden}` : `${line.op} ${line.text}`)),
    ).toEqual([
      "gap 8",
      "same s8",
      "same s9",
      "remove old",
      "add new",
      "same s0",
      "same s1",
      "gap 8",
    ]);
  });

  test("a short file is shown whole, with no fold", () => {
    expect(foldUnchanged(lineDiff("a\nb\nc", "a\nB\nc")).some((line) => line.op === "gap")).toBe(
      false,
    );
  });
});
