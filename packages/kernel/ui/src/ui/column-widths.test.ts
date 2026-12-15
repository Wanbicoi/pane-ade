import { describe, expect, test } from "bun:test";
import { resizeColumn, totalWidth } from "./column-widths.ts";

describe("resizeColumn", () => {
  test("sets one column and leaves the others", () => {
    expect(resizeColumn([100, 200, 300], 1, 250)).toEqual([100, 250, 300]);
  });

  test("never goes below the minimum", () => {
    expect(resizeColumn([100, 200], 0, -40)).toEqual([48, 200]);
  });

  test("rounds to whole pixels", () => {
    expect(resizeColumn([100, 200], 1, 150.6)).toEqual([100, 151]);
  });

  test("ignores an index outside the table", () => {
    const widths = [100, 200];
    expect(resizeColumn(widths, 2, 90)).toBe(widths);
    expect(resizeColumn(widths, -1, 90)).toBe(widths);
  });

  test("does not mutate its input", () => {
    const widths = [100, 200];
    resizeColumn(widths, 0, 300);
    expect(widths).toEqual([100, 200]);
  });
});

describe("totalWidth", () => {
  test("sums the columns", () => {
    expect(totalWidth([100, 200, 50])).toBe(350);
    expect(totalWidth([])).toBe(0);
  });
});
