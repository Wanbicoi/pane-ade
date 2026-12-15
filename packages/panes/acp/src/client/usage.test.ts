import { describe, expect, test } from "bun:test";
import { formatUsage } from "./usage.ts";

describe("formatUsage", () => {
  test("writes tokens in thousands and says the exact figures and the share on hover", () => {
    expect(formatUsage({ used: 42_000, size: 200_000 })).toEqual({
      label: "42k / 200k",
      title: "42,000 of 200,000 tokens in the context window (21%)",
    });
  });

  test("keeps a decimal where it matters, and small or huge counts readable", () => {
    expect(formatUsage({ used: 1500, size: 1_000_000 })?.label).toBe("1.5k / 1M");
    expect(formatUsage({ used: 640, size: 8000 })?.label).toBe("640 / 8k");
  });

  test("shows nothing before the agent reports, or for a window of no size", () => {
    expect(formatUsage(null)).toBeUndefined();
    expect(formatUsage({ used: 5, size: 0 })).toBeUndefined();
  });
});
