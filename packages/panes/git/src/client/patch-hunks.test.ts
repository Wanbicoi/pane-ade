/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { additionPatch } from "../server/patch.ts";
import { changedLinesOf, patchFile } from "./patch-hunks.ts";

const MODIFIED = [
  "diff --git a/a.txt b/a.txt",
  "index 1111111..2222222 100644",
  "--- a/a.txt",
  "+++ b/a.txt",
  "@@ -1,4 +1,4 @@",
  " one",
  "-two",
  "+2",
  " three",
  " four",
  "@@ -20,3 +20,4 @@",
  " twenty",
  "+twenty and a half",
  " twenty one",
  " twenty two",
  "",
].join("\n");

describe("patchFile", () => {
  test("reads each hunk of a modified file with its line numbers", () => {
    const file = patchFile(MODIFIED);

    expect(file.type).toBe("modify");
    expect(file.hunks.map((hunk) => [hunk.oldStart, hunk.oldLines, hunk.newStart])).toEqual([
      [1, 4, 1],
      [20, 3, 20],
    ]);
  });

  test("reads the patch the server writes for a file git does not track", () => {
    const file = patchFile(additionPatch("new.txt", "a\nb\n").patch);

    expect(file.type).toBe("add");
    expect(file.hunks).toHaveLength(1);
    expect(changedLinesOf(file.hunks)).toBe(2);
  });

  test("reads a new empty file as a patch with no hunk", () => {
    expect(patchFile(additionPatch("empty.txt", "").patch).hunks).toEqual([]);
  });

  test("has no hunk in an empty patch", () => {
    expect(patchFile("").hunks).toEqual([]);
  });
});

describe("changedLinesOf", () => {
  test("counts added and deleted lines, not context", () => {
    expect(changedLinesOf(patchFile(MODIFIED).hunks)).toBe(3);
  });
});
