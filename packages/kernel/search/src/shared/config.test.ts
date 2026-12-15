import { describe, expect, test } from "bun:test";
import { SEARCH_DEFAULT_CONFIG, searchConfigSchema } from "./config.ts";

function decode(raw: unknown) {
  const result = searchConfigSchema.safeParse(raw);
  return result.success ? result.data : null;
}

describe("search config schema", () => {
  test("defaults openPlacement to tab", () => {
    expect(decode({})?.openPlacement).toBe("tab");
    expect(SEARCH_DEFAULT_CONFIG.openPlacement).toBe("tab");
    expect(decode({})).toEqual(SEARCH_DEFAULT_CONFIG);
  });

  test("defaults skip build output and binaries and hide nothing else", () => {
    const config = decode({});
    expect(config?.ignore).toContain("node_modules/");
    expect(config?.ignore).toContain("*.pdf");
    expect(config?.hidden).toEqual([]);
  });

  test("accepts every placement", () => {
    for (const placement of ["replace", "tab", "split", "float"] as const) {
      expect(decode({ openPlacement: placement })?.openPlacement).toBe(placement);
    }
  });

  test("rejects unknown keys and values", () => {
    expect(decode({ openPlacement: "reuse" })).toBeNull();
    expect(decode({ openFiles: "new" })).toBeNull();
    expect(decode(null)).toBeNull();
    expect(decode([])).toBeNull();
    expect(decode("tab")).toBeNull();
  });
});
