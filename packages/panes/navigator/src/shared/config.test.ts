import { describe, expect, test } from "bun:test";
import { navigatorConfigSchema } from "./config.ts";
import { MAX_STOPS, MAX_STOPS_LIMIT } from "./stop.ts";

describe("navigator config", () => {
  test("keeps the default limit when no config is given", () => {
    expect(navigatorConfigSchema.parse({})).toEqual({ maxStops: MAX_STOPS });
    expect(navigatorConfigSchema.parse(undefined)).toEqual({ maxStops: MAX_STOPS });
  });

  test("accepts a limit between the floor and the ceiling", () => {
    expect(navigatorConfigSchema.parse({ maxStops: 10 }).maxStops).toBe(10);
    expect(navigatorConfigSchema.parse({ maxStops: MAX_STOPS_LIMIT }).maxStops).toBe(
      MAX_STOPS_LIMIT,
    );
  });

  test("refuses a limit outside the range or an unknown key", () => {
    expect(navigatorConfigSchema.safeParse({ maxStops: 9 }).success).toBe(false);
    expect(navigatorConfigSchema.safeParse({ maxStops: MAX_STOPS_LIMIT + 1 }).success).toBe(false);
    expect(navigatorConfigSchema.safeParse({ maxStops: 10.5 }).success).toBe(false);
    expect(navigatorConfigSchema.safeParse({ other: 1 }).success).toBe(false);
  });
});
