import { describe, expect, test } from "bun:test";
import { defineContract } from "../shared/contract.ts";
import { type ConformanceSuite, runConformance } from "./conformance.ts";

const contract = defineContract({ id: "counter", version: { major: 1, minor: 0 }, methods: {} });

describe("runConformance", () => {
  test("reports each check as a pass or a failure with its error", async () => {
    const suite: ConformanceSuite<{ value: number }> = {
      contract,
      checks: [
        { name: "reads the value", run: async (service) => expect(service.value).toBe(1) },
        {
          name: "fails loudly",
          run: async () => {
            throw new Error("boom");
          },
        },
      ],
    };
    const results = await runConformance(suite, { value: 1 });
    expect(results).toEqual([
      { name: "reads the value", ok: true },
      { name: "fails loudly", ok: false, error: "boom" },
    ]);
    // The union narrows: only a failed check carries an error.
    const failed = results.find((result) => !result.ok);
    expect(failed?.ok).toBe(false);
    expect(failed && !failed.ok ? failed.error : undefined).toBe("boom");
  });

  test("gives every check a fresh fixture and cleans it up", async () => {
    const seen: number[] = [];
    const cleaned: number[] = [];
    let created = 0;
    const suite: ConformanceSuite<undefined, number> = {
      contract,
      fixture: async () => {
        const value = ++created;
        return { value, cleanup: async () => void cleaned.push(value) };
      },
      checks: [
        { name: "first", run: async (_service, value) => void seen.push(value) },
        { name: "second", run: async (_service, value) => void seen.push(value) },
      ],
    };
    const results = await runConformance(suite, undefined);
    expect(results.every((result) => result.ok)).toBe(true);
    expect(seen).toEqual([1, 2]);
    expect(cleaned).toEqual([1, 2]);
  });

  test("a failing check still cleans up its fixture and the runner never throws", async () => {
    const cleaned: string[] = [];
    const suite: ConformanceSuite<undefined> = {
      contract,
      fixture: async () => ({
        value: undefined,
        cleanup: async () => void cleaned.push("clean"),
      }),
      checks: [
        {
          name: "throws a string",
          run: async () => {
            throw "not an error";
          },
        },
      ],
    };
    const results = await runConformance(suite, undefined);
    expect(results).toEqual([{ name: "throws a string", ok: false, error: "not an error" }]);
    expect(cleaned).toEqual(["clean"]);
  });
});
