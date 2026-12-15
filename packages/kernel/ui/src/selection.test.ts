import { afterEach, describe, expect, test } from "bun:test";
import { selectedRangeIn } from "./selection.ts";

afterEach(() => {
  document.body.innerHTML = "";
  document.getSelection()?.removeAllRanges();
});

function fixture() {
  document.body.innerHTML = `<div id="box"><p id="inner">hello world</p><p id="blank">   </p></div><p id="outer">elsewhere</p>`;
  const box = document.getElementById("box");
  const inner = document.getElementById("inner")?.firstChild;
  const blank = document.getElementById("blank")?.firstChild;
  const outer = document.getElementById("outer")?.firstChild;
  if (!box || !inner || !blank || !outer) throw new Error("fixture did not render");
  return { box, inner, blank, outer };
}

function select(start: Node, startOffset: number, end: Node, endOffset: number): void {
  const range = document.createRange();
  range.setStart(start, startOffset);
  range.setEnd(end, endOffset);
  document.getSelection()?.removeAllRanges();
  document.getSelection()?.addRange(range);
}

describe("selectedRangeIn", () => {
  test("gives the selected text and its range inside the element", () => {
    const { box, inner } = fixture();
    select(inner, 0, inner, 5);
    expect(selectedRangeIn(box)?.text).toBe("hello");
  });

  test("reads nothing for a selection that reaches outside the element", () => {
    const { box, inner, outer } = fixture();
    select(inner, 0, outer, 4);
    expect(selectedRangeIn(box)).toBeUndefined();
  });

  test("reads nothing for an empty selection", () => {
    const { box, inner } = fixture();
    select(inner, 2, inner, 2);
    expect(selectedRangeIn(box)).toBeUndefined();
  });

  test("reads nothing for a blank selection", () => {
    const { box, blank } = fixture();
    select(blank, 0, blank, 3);
    expect(selectedRangeIn(box)).toBeUndefined();
  });
});
