import { describe, expect, test } from "bun:test";
import ts from "typescript";
import { findBaselineFailures, findViolations } from "./boolean-params.ts";

const at = (file: string, line: number) => ({ file, line, message: "flag" });

function parse(text: string, file = "fixture.ts"): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function messages(text: string): string[] {
  return findViolations(parse(text), "fixture.ts").map((violation) => violation.message);
}

describe("boolean flag parameters", () => {
  test("flags a boolean parameter of a function declaration", () => {
    expect(messages("function render(data: string, expanded: boolean) {}")).toHaveLength(1);
  });

  test("names the function and the flag in the message", () => {
    expect(messages("function render(data: string, expanded: boolean) {}")[0]).toContain(
      "render takes the boolean flag `expanded`",
    );
  });

  test("flags an optional boolean parameter", () => {
    expect(messages("function open(flag?: boolean) {}")).toHaveLength(1);
  });

  test("flags a boolean-or-undefined parameter", () => {
    expect(messages("const show = (flag: boolean | undefined) => flag;")).toHaveLength(1);
  });

  test("flags a boolean parameter of a method", () => {
    expect(messages("class A { run(force: boolean) {} }")).toHaveLength(1);
  });

  test("flags a boolean parameter of a constructor", () => {
    expect(messages("class A { constructor(strict: boolean) {} }")).toHaveLength(1);
  });

  test("flags a boolean parameter of a function expression", () => {
    expect(messages("const f = function (on: boolean) {};")).toHaveLength(1);
  });

  test("allows a boolean inside an object parameter", () => {
    expect(messages("function go(options: { force: boolean }) {}")).toEqual([]);
  });

  test("allows a boolean return type", () => {
    expect(messages("function ready(): boolean { return true; }")).toEqual([]);
  });

  test("allows a boolean in a function type alias", () => {
    expect(messages("type Flag = (on: boolean) => void;")).toEqual([]);
  });

  test("allows a named options parameter", () => {
    expect(messages("function render(data: string, options: RenderOptions) {}")).toEqual([]);
  });

  test("allows a function with no boolean parameter", () => {
    expect(messages("function renderExpanded(data: string) {}")).toEqual([]);
  });
});

describe("the baseline gate", () => {
  test("fails every violation of a file that grew past its baseline", () => {
    const violations = [at("a.ts", 1), at("a.ts", 2)];
    expect(findBaselineFailures(violations, { "a.ts": 1 })).toEqual(violations);
  });

  test("passes a file at its baseline count", () => {
    expect(findBaselineFailures([at("a.ts", 1), at("a.ts", 2)], { "a.ts": 2 })).toEqual([]);
  });

  test("passes a file that shrank below its baseline", () => {
    expect(findBaselineFailures([at("a.ts", 1)], { "a.ts": 3 })).toEqual([]);
  });

  test("fails a new file with no baseline entry", () => {
    expect(findBaselineFailures([at("new.ts", 4)], {})).toEqual([at("new.ts", 4)]);
  });
});
