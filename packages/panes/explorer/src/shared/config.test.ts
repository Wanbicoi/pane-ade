/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { EXPLORER_DEFAULT_CONFIG, explorerConfigSchema } from "./config.ts";

function decode(raw: unknown) {
  const result = explorerConfigSchema.safeParse(raw);
  return result.success ? result.data : null;
}

describe("explorer config schema", () => {
  test("defaults to an empty ignore list, dot-files hidden and a one-minute fetch", () => {
    const defaults = { ignore: [], hidden: [".*"], fetchSeconds: 60, changesPollSeconds: 5 };
    expect(decode({})).toEqual(defaults);
    expect(EXPLORER_DEFAULT_CONFIG).toEqual(defaults);
  });

  test("keeps valid picomatch patterns", () => {
    expect(decode({ ignore: ["dist/", "!keep.log"] })).toEqual({
      ignore: ["dist/", "!keep.log"],
      hidden: [".*"],
      fetchSeconds: 60,
      changesPollSeconds: 5,
    });
  });

  test("takes its own hidden patterns", () => {
    expect(decode({ hidden: [] })?.hidden).toEqual([]);
    expect(decode({ hidden: [".*", "!.github"] })?.hidden).toEqual([".*", "!.github"]);
  });

  test("takes a changes poll interval, and 0 disables polling", () => {
    expect(decode({ changesPollSeconds: 0 })?.changesPollSeconds).toBe(0);
    expect(decode({ changesPollSeconds: 3601 })).toBeNull();
  });

  test("takes a fetch interval, and 0 disables fetching", () => {
    expect(decode({ fetchSeconds: 0 })?.fetchSeconds).toBe(0);
    expect(decode({ fetchSeconds: 3601 })).toBeNull();
    expect(decode({ fetchSeconds: -1 })).toBeNull();
  });

  test("rejects invalid input", () => {
    expect(decode({ ignore: "dist/" })).toBeNull();
    expect(decode({ unknown: true })).toBeNull();
    expect(decode(null)).toBeNull();
  });
});
