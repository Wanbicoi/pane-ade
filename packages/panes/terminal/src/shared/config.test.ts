import { describe, expect, test } from "bun:test";
import { terminalConfigSchema } from "./config.ts";

function decode(raw: unknown) {
  const result = terminalConfigSchema.safeParse(raw);
  return result.success ? result.data : null;
}

describe("terminal config schema", () => {
  test("defaults shell to null", () => {
    expect(decode({})).toEqual({ shell: null, gpuAcceleration: true });
    expect(decode(undefined)).toEqual({ shell: null, gpuAcceleration: true });
  });

  test("accepts a shell path", () => {
    expect(decode({ shell: "/bin/sh" })).toEqual({ shell: "/bin/sh", gpuAcceleration: true });
  });

  test("rejects unknown keys and non-string shells", () => {
    expect(decode({ shell: 5 })).toBeNull();
    expect(decode({ shells: "/bin/sh" })).toBeNull();
    expect(decode(null)).toBeNull();
    expect(decode([])).toBeNull();
  });
});
