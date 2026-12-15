import { describe, expect, test } from "bun:test";
import { PaneAdeError } from "./errors.ts";
import { parsePositiveInt } from "./numeric.ts";

describe("parsePositiveInt", () => {
  test("reads digits from a flag or environment value", () => {
    expect(parsePositiveInt("--count", "12")).toBe(12);
    expect(parsePositiveInt("STRESS_RUNS", 3)).toBe(3);
  });

  test("rejects zero, negatives, decimals and text, naming the input", () => {
    for (const value of ["0", "-1", "1.5", "1e3", "many", ""]) {
      expect(() => parsePositiveInt("BENCH_LINES", value)).toThrow(PaneAdeError);
      expect(() => parsePositiveInt("BENCH_LINES", value)).toThrow(
        `invalid BENCH_LINES "${value}": expected a positive integer`,
      );
    }
  });
});
