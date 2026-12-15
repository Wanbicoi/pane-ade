import { describe, expect, test } from "bun:test";
import { blockForLine } from "./restored-block.ts";

describe("blockForLine", () => {
  const starts = [1, 4, 9, 12];

  test("picks the block the line falls in", () => {
    expect(blockForLine(starts, 5)).toBe(1);
    expect(blockForLine(starts, 12)).toBe(3);
  });

  test("picks the block a line starts", () => {
    expect(blockForLine(starts, 9)).toBe(2);
  });

  test("picks nothing above the first block or with no blocks", () => {
    expect(blockForLine([3, 8], 1)).toBeNull();
    expect(blockForLine([], 7)).toBeNull();
  });
});
