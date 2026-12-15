import type { PaneSelection } from "@pane-ade/sdk";
import type { SelectedRange } from "@pane-ade/ui";

interface ReviewContext {
  range: string;
  /** The folder the range is read in, when it is not the workspace's own (a worktree). */
  root: string | null;
}

const SECTION = '[data-pane-ade-slot="review-section"]';
const ROW = "tr.diff-line";
const GUTTER = ".diff-gutter";

function elementOf(node: Node): Element | null {
  return node instanceof Element ? node : node.parentElement;
}

/** The line number a gutter cell shows; undefined when it shows none, as on the side a line is missing from. */
function numberIn(cell: Element | undefined): number | undefined {
  const value = Number.parseInt(cell?.textContent ?? "", 10);
  return Number.isNaN(value) ? undefined : value;
}

/** The new side's line number of a row: the last gutter of a row, in one column or two. */
function newNumberOf(row: Element): number | undefined {
  const gutters = row.querySelectorAll(GUTTER);
  return numberIn(gutters[gutters.length - 1]);
}

/** The line of a DOM position in the file's diff, on the new side; undefined outside a row of the diff. */
function lineAt(node: Node): number | undefined {
  const row = elementOf(node)?.closest(ROW);
  if (!row) return undefined;
  const own = newNumberOf(row);
  if (own !== undefined) return own;
  // A removed line has no line of its own: it counts as the line it sits before, or the one above when none follows.
  const rows = [...(row.closest("table")?.querySelectorAll(ROW) ?? [])];
  const at = rows.indexOf(row);
  for (const next of rows.slice(at + 1)) {
    const line = newNumberOf(next);
    if (line !== undefined) return line;
  }
  for (const earlier of rows.slice(0, at).reverse()) {
    const line = newNumberOf(earlier);
    if (line !== undefined) return line;
  }
  return undefined;
}

// @unit git.review-selection Cite the review text a selection covers by its file, lines and range
// The section a selection starts in names the file. The lines are the new
// side's, read from the line numbers the patch view draws beside the code; a
// removed line has none of its own, so it counts as the line it sits at.
export function reviewSelection(
  { text, range: span }: SelectedRange,
  { range, root }: ReviewContext,
): PaneSelection {
  const path = elementOf(span.startContainer)?.closest(SECTION)?.getAttribute("aria-label");
  // An unlabelled section names no file, the same as no section.
  if (path === null || path === undefined || path === "") return { text, cite: `review ${range}` };
  const start = lineAt(span.startContainer);
  const end = lineAt(span.endContainer);
  const where = root === null ? {} : { root };
  if (start === undefined || end === undefined) {
    return { text, cite: `${path} (${range})`, data: { range } };
  }
  const [startLine, endLine] = start <= end ? [start, end] : [end, start];
  const lines = startLine === endLine ? `${startLine}` : `${startLine}-${endLine}`;
  return {
    text,
    cite: `${path}:${lines} (${range})`,
    file: { path, startLine, endLine, ...where },
    data: { range },
  };
}
