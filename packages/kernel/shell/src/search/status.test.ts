import { describe, expect, test } from "bun:test";
import { searchStatus } from "./status.ts";

describe("searchStatus", () => {
  test("an error wins over anything on screen", () => {
    expect(searchStatus("error", 0)).toBe("error");
    expect(searchStatus("error", 3)).toBe("error");
  });

  test("loading shows only when there is nothing to show yet", () => {
    expect(searchStatus("loading", 0)).toBe("loading");
    expect(searchStatus("loading", 3)).toBe("ready");
  });

  test("no results in the idle or ready state is empty", () => {
    expect(searchStatus("idle", 0)).toBe("empty");
    expect(searchStatus("ready", 0)).toBe("empty");
  });

  test("results are ready", () => {
    expect(searchStatus("idle", 2)).toBe("ready");
    expect(searchStatus("ready", 2)).toBe("ready");
  });
});
