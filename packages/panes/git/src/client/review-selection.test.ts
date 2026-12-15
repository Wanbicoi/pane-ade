import { afterEach, describe, expect, test } from "bun:test";
import { selectedRangeIn } from "@pane-ade/ui";
import { reviewSelection } from "./review-selection.ts";

afterEach(() => {
  document.body.innerHTML = "";
  document.getSelection()?.removeAllRanges();
});

/** A review column with one file section, and the browser's selection over part of a line. */
function selectIn(text: string, from: number, to: number) {
  document.body.innerHTML = `
    <div id="column">
      <section data-pane-ade-slot="review-section" aria-label="src/a.ts">
        <p id="line">${text}</p>
      </section>
      <p id="loose">no file</p>
    </div>`;
  const column = document.getElementById("column");
  const node = document.getElementById("line")?.firstChild;
  if (!column || !node) throw new Error("fixture did not render");
  const range = document.createRange();
  range.setStart(node, from);
  range.setEnd(node, to);
  document.getSelection()?.removeAllRanges();
  document.getSelection()?.addRange(range);
  const selected = selectedRangeIn(column);
  if (!selected) throw new Error("nothing selected");
  return { column, selected };
}

describe("review selection", () => {
  test("cites the file the selection is in and the range under review", () => {
    const { selected } = selectIn("const answer = 42;", 6, 12);
    expect(reviewSelection(selected, { range: "main...HEAD", root: "/wt" })).toEqual({
      text: "answer",
      cite: "src/a.ts (main...HEAD)",
      data: { range: "main...HEAD" },
    });
  });

  test("a selection in no file section cites the review", () => {
    const { column } = selectIn("const answer = 42;", 0, 5);
    const loose = document.getElementById("loose")?.firstChild;
    if (!loose) throw new Error("fixture did not render");
    document.getSelection()?.getRangeAt(0).selectNodeContents(loose);
    const selected = selectedRangeIn(column);
    if (!selected) throw new Error("nothing selected");
    expect(reviewSelection(selected, { range: "main...HEAD", root: null })).toEqual({
      text: "no file",
      cite: "review main...HEAD",
    });
  });
});

const ROWS = `
  <tr class="diff-line"><td class="diff-gutter">10</td><td class="diff-gutter">10</td><td class="diff-code" id="a">alpha</td></tr>
  <tr class="diff-line"><td class="diff-gutter">11</td><td class="diff-gutter"></td><td class="diff-code" id="b">removed</td></tr>
  <tr class="diff-line"><td class="diff-gutter"></td><td class="diff-gutter">11</td><td class="diff-code" id="c">added</td></tr>
  <tr class="diff-line"><td class="diff-gutter">12</td><td class="diff-gutter">12</td><td class="diff-code" id="d">delta</td></tr>
  <tr class="diff-line"><td class="diff-gutter">13</td><td class="diff-gutter"></td><td class="diff-code" id="e">last removed</td></tr>`;

/** The browser's selection from one code cell of a patch to another, in a review column. */
function selectRows(rows: string, from: string, to: string) {
  document.body.innerHTML = `
    <div id="column">
      <section data-pane-ade-slot="review-section" aria-label="src/a.ts">
        <table class="diff"><tbody>${rows}</tbody></table>
      </section>
    </div>`;
  const column = document.getElementById("column");
  const first = document.getElementById(from)?.firstChild;
  const last = document.getElementById(to)?.firstChild;
  if (!column || !first || !last) throw new Error("fixture did not render");
  const range = document.createRange();
  range.setStart(first, 0);
  range.setEnd(last, last.textContent?.length ?? 0);
  document.getSelection()?.removeAllRanges();
  document.getSelection()?.addRange(range);
  const selected = selectedRangeIn(column);
  if (!selected) throw new Error("nothing selected");
  return selected;
}

const CONTEXT = { range: "main...HEAD", root: null };

describe("review selection in a patch", () => {
  test("cites the line a selection is on", () => {
    const selection = reviewSelection(selectRows(ROWS, "a", "a"), CONTEXT);

    expect(selection.cite).toBe("src/a.ts:10 (main...HEAD)");
    expect(selection.file).toEqual({ path: "src/a.ts", startLine: 10, endLine: 10 });
  });

  test("cites the lines between where a selection starts and ends", () => {
    const selection = reviewSelection(selectRows(ROWS, "a", "d"), CONTEXT);

    expect(selection.cite).toBe("src/a.ts:10-12 (main...HEAD)");
    expect(selection.file).toEqual({ path: "src/a.ts", startLine: 10, endLine: 12 });
  });

  test("counts a removed line as the line it sits before", () => {
    const selection = reviewSelection(selectRows(ROWS, "b", "b"), CONTEXT);

    expect(selection.cite).toBe("src/a.ts:11 (main...HEAD)");
  });

  test("counts a removed line with nothing after it as the line above", () => {
    const selection = reviewSelection(selectRows(ROWS, "e", "e"), CONTEXT);

    expect(selection.cite).toBe("src/a.ts:12 (main...HEAD)");
  });

  test("reads the new side's gutter of a split patch", () => {
    const split = `
      <tr class="diff-line"><td class="diff-gutter">20</td><td class="diff-code" id="x">old</td><td class="diff-gutter">21</td><td class="diff-code">new</td></tr>`;

    expect(reviewSelection(selectRows(split, "x", "x"), CONTEXT).cite).toBe(
      "src/a.ts:21 (main...HEAD)",
    );
  });

  test("names the checkout when the review reads a worktree", () => {
    const selection = reviewSelection(selectRows(ROWS, "a", "a"), { range: "main", root: "/wt" });

    expect(selection.file).toEqual({ path: "src/a.ts", startLine: 10, endLine: 10, root: "/wt" });
  });
});
