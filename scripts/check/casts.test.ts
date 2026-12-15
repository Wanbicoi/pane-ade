import { describe, expect, test } from "bun:test";
import ts from "typescript";
import { findViolations, isIgnoredPath } from "./casts.ts";

function parse(text: string, file = "fixture.ts"): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function rules(text: string): string[] {
  return findViolations(parse(text), "fixture.ts").map((violation) => violation.rule);
}

describe("conversion casts", () => {
  test("flags an `as` conversion", () => {
    const violations = findViolations(parse("const value = payload as Payload;"), "fixture.ts");
    expect(violations).toHaveLength(1);
    expect(violations[0]?.rule).toBe("TS-04");
    expect(violations[0]?.message).toContain("as Payload");
  });

  test("flags an angle-bracket assertion", () => {
    expect(rules("const value = <Payload>payload;")).toEqual(["TS-04"]);
  });

  test("allows `as const` and `satisfies`", () => {
    expect(
      rules('const a = ["x"] as const; const b = { a: 1 } satisfies Record<string, number>;'),
    ).toEqual([]);
  });
});

describe("caught errors", () => {
  test("flags a typed catch callback", () => {
    expect(rules("promise.catch((error: Error) => error.message);")).toEqual(["TS-30"]);
  });

  test("flags a typed catch clause and `any`", () => {
    expect(rules("try { run(); } catch (error: any) { report(error); }")).toEqual(["TS-30"]);
  });

  test("allows `unknown` caught errors", () => {
    expect(rules("promise.catch((error: unknown) => report(error));")).toEqual([]);
    expect(rules("try { run(); } catch (error: unknown) { report(error); }")).toEqual([]);
  });
});

describe("documented exceptions", () => {
  test("passes with an adjacent exception and exit condition", () => {
    const source = [
      "// rules: TS-04 exception — vendor typings are wrong; remove when @vendor/lib ships",
      "// the fixed .d.ts (tracked in #1234).",
      "const raw = payload as VendorPayload;",
    ].join("\n");
    expect(rules(source)).toEqual([]);
  });

  test("passes with a trailing exception on the cast line", () => {
    const source =
      "const raw = payload as VendorPayload; // rules: TS-04 exception — vendor typings; remove when @vendor/lib ships";
    expect(rules(source)).toEqual([]);
  });

  test("finds an exception after a template literal with an interpolation", () => {
    const source = [
      // NOTE: The `\u0024` keeps the fixture's interpolation out of Biome's string rule.
      "const path = `\u0024{base}/\u0024{name}`;",
      "// rules: TS-04 exception — vendor typings are wrong; remove when @vendor/lib ships",
      "const raw = payload as VendorPayload;",
    ].join("\n");
    expect(rules(source)).toEqual([]);
  });

  test("rejects an exception without an exit condition", () => {
    const violations = findViolations(
      parse(
        [
          "// rules: TS-04 exception — vendor typings are wrong",
          "const raw = payload as VendorPayload;",
        ].join("\n"),
      ),
      "fixture.ts",
    );
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toContain("malformed TS-04 exception");
  });

  test("rejects an exception for a different rule", () => {
    const source = [
      "// rules: TS-30 exception — vendor typings are wrong; remove when @vendor/lib ships",
      "const raw = payload as VendorPayload;",
    ].join("\n");
    expect(rules(source)).toEqual(["TS-04"]);
  });

  test("does not excuse a cast on the line above the exception", () => {
    const source = [
      "const first = payload as First;",
      "// rules: TS-04 exception — vendor typings; remove when @vendor/lib ships",
      "const second = payload as Second;",
    ].join("\n");
    expect(rules(source)).toEqual(["TS-04"]);
  });

  test("ignores exception text inside a string", () => {
    const source = [
      'const note = "rules: TS-04 exception — not a comment; remove when never";',
      "const raw = payload as VendorPayload;",
    ].join("\n");
    expect(rules(source)).toEqual(["TS-04"]);
  });
});

describe("scope", () => {
  test("ignores tests, test support, and declarations", () => {
    expect(isIgnoredPath("packages/a/src/a.test.ts")).toBe(true);
    expect(isIgnoredPath("packages/a/src/a.test.tsx")).toBe(true);
    expect(isIgnoredPath("packages/a/src/a.spec.ts")).toBe(true);
    expect(isIgnoredPath("packages/a/src/test-support.ts")).toBe(true);
    expect(isIgnoredPath("packages/a/src/env.d.ts")).toBe(true);
    expect(isIgnoredPath("packages/a/src/a.ts")).toBe(false);
    expect(isIgnoredPath("packages/a/src/a.tsx")).toBe(false);
  });
});
