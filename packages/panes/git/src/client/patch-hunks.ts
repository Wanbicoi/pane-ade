import { type DiffType, type HunkData, isNormal, parseDiff } from "react-diff-view";

/** A diff with more changed lines than this starts behind a button in an all-files review. */
export const LARGE_DIFF_LINES = 600;

/** One file's patch read into the shape the patch view draws. */
export interface PatchFile {
  type: DiffType;
  hunks: HunkData[];
}

// @unit git.patch-hunks Read a file's unified diff into hunks
// A patch holds one file, so only the first file git named is read. A patch
// with no hunk (an empty file, or a change that is only whitespace) has none to draw.
export function patchFile(patch: string): PatchFile {
  const [file] = parseDiff(patch, { nearbySequences: "zip" });
  return file ? { type: file.type, hunks: file.hunks } : { type: "modify", hunks: [] };
}

// @unit git.patch-changed-lines Count the lines a patch adds and deletes
export function changedLinesOf(hunks: readonly HunkData[]): number {
  let lines = 0;
  for (const hunk of hunks) {
    for (const change of hunk.changes) {
      if (!isNormal(change)) lines += 1;
    }
  }
  return lines;
}
