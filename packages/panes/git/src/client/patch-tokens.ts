import { type HighlightRun, highlightLines } from "@pane-ade/ui";
import {
  type HunkData,
  type HunkTokens,
  isDelete,
  isInsert,
  markEdits,
  pickRanges,
  type RangeTokenNode,
  tokenize,
} from "react-diff-view";

/** A coloured stretch of a line, which the patch view draws as a `patch-token`. */
interface SyntaxRange extends RangeTokenNode {
  type: "syntax";
  properties: { token: string };
}

interface HunkRanges {
  old: SyntaxRange[];
  current: SyntaxRange[];
}

function rangesOf(runs: readonly (readonly HighlightRun[])[], firstLine: number): SyntaxRange[] {
  const ranges: SyntaxRange[] = [];
  runs.forEach((line, index) => {
    let start = 0;
    for (const run of line) {
      if (run.token !== undefined && run.text.length > 0) {
        ranges.push({
          type: "syntax",
          lineNumber: firstLine + index,
          start,
          length: run.text.length,
          properties: { token: run.token },
        });
      }
      start += run.text.length;
    }
  });
  return ranges;
}

// @unit git.hunk-ranges Find the coloured stretches of one hunk's old and new lines
async function hunkRanges(path: string, hunk: HunkData): Promise<HunkRanges> {
  const oldText = hunk.changes
    .filter((change) => !isInsert(change))
    .map((change) => change.content)
    .join("\n");
  const newText = hunk.changes
    .filter((change) => !isDelete(change))
    .map((change) => change.content)
    .join("\n");
  // @call ui.highlight-lines Colour each side's lines by the file's grammar
  const [oldRuns, newRuns] = await Promise.all([
    oldText === "" ? undefined : highlightLines(path, oldText),
    newText === "" ? undefined : highlightLines(path, newText),
  ]);
  return {
    old: oldRuns ? rangesOf(oldRuns, hunk.oldStart) : [],
    current: newRuns ? rangesOf(newRuns, hunk.newStart) : [],
  };
}

// @unit git.syntax-ranges Find the coloured stretches of the lines a patch shows
// Each hunk's old lines and new lines are read as a piece of the file, so the
// colours of a stretch inside a long comment or string can be off, as they are
// in any view of a patch that does not read the whole file. The hunks are
// independent, so they are read together and kept in order.
async function syntaxRanges(path: string, hunks: readonly HunkData[]): Promise<HunkRanges> {
  const perHunk = await Promise.all(hunks.map((hunk) => hunkRanges(path, hunk)));
  return {
    old: perHunk.flatMap((ranges) => ranges.old),
    current: perHunk.flatMap((ranges) => ranges.current),
  };
}

// @unit git.patch-tokens Colour a patch's code by its file's grammar and mark the words that changed
// A file without a grammar, or too large to colour, is drawn plain.
export async function patchTokens(path: string, hunks: HunkData[]): Promise<HunkTokens> {
  const ranges = await syntaxRanges(path, hunks);
  return tokenize(hunks, {
    enhancers: [pickRanges(ranges.old, ranges.current), markEdits(hunks, { type: "line" })],
  });
}
