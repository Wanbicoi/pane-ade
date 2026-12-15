#!/usr/bin/env bun
/**
 * Enforces GN-23, no boolean flag parameters: `render(data, true)` is unreadable, so a
 * function takes two functions or a named option instead. Existing violations sit in
 * boolean-params.baseline.json (./scripts/check/boolean-params.baseline.json) and may only shrink: a file may not gain
 * a violation. `--update-baseline` rewrites the baseline from the tree.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";
import { z } from "zod";
import { walkFiles } from "../lib/fs.ts";

const ROOT = join(import.meta.dir, "../..");
const BASELINE_FILE = join(import.meta.dir, "boolean-params.baseline.json");

interface BooleanParamViolation {
  readonly file: string;
  readonly line: number;
  readonly message: string;
}

function isFunctionLike(node: ts.Node): node is ts.SignatureDeclaration {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node) ||
    ts.isConstructorDeclaration(node)
  );
}

/** `boolean`, `boolean | undefined` and `flag?: boolean` all count. */
function isBooleanType(type: ts.TypeNode): boolean {
  if (type.kind === ts.SyntaxKind.BooleanKeyword) return true;
  return ts.isUnionTypeNode(type) && type.types.some((member) => isBooleanType(member));
}

/**
 * Returns one entry per parameter of a function, method, constructor or function
 * expression typed boolean, including `boolean | undefined` and optional parameters.
 * Each entry carries the 1-based line of the parameter and the GN-23 message.
 * The function is pure and does not throw on any parsed source; it returns `[]`
 * when there are none. `source` must come from `ts.createSourceFile`, since the walk and
 * the line lookup read its node positions.
 */
export function findViolations(source: ts.SourceFile, file: string): BooleanParamViolation[] {
  const path = relative(ROOT, file).split(sep).join("/");
  const violations: BooleanParamViolation[] = [];
  const visit = (node: ts.Node): void => {
    if (isFunctionLike(node)) {
      const declaredName = "name" in node ? node.name : undefined;
      const name = declaredName ? declaredName.getText(source) : "function";
      for (const parameter of node.parameters) {
        if (parameter.type && isBooleanType(parameter.type)) {
          const line = source.getLineAndCharacterOfPosition(parameter.getStart(source)).line + 1;
          violations.push({
            file: path,
            line,
            message: `${name} takes the boolean flag \`${parameter.name.getText(source)}\`; use two functions or a named option (GN-23)`,
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return violations;
}

function walk(dir: string): string[] {
  return walkFiles(dir, (name) => /\.tsx?$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name), {
    skip: [".git"],
  });
}

function scan(file: string): BooleanParamViolation[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  return findViolations(source, file);
}

const BASELINE_SCHEMA = z.record(z.string(), z.number().int().nonnegative());

function readBaseline(): Record<string, number> {
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(BASELINE_FILE, "utf8"));
  } catch (error) {
    throw new Error(
      `${BASELINE_FILE} is not readable JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const result = BASELINE_SCHEMA.safeParse(json);
  if (!result.success) {
    throw new Error(`${BASELINE_FILE} does not match { file: count }: ${result.error.message}`);
  }
  return result.data;
}

/** Counts the violations per file, the unit the baseline records. */
function countByFile(violations: readonly BooleanParamViolation[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const violation of violations) {
    counts[violation.file] = (counts[violation.file] ?? 0) + 1;
  }
  return counts;
}

/**
 * Returns every violation of a file whose count exceeds its baseline count; a file
 * at or under its baseline passes, and a file missing from the baseline has none allowed.
 */
export function findBaselineFailures(
  violations: readonly BooleanParamViolation[],
  baseline: Record<string, number>,
): BooleanParamViolation[] {
  const counts = countByFile(violations);
  return violations.filter(
    (violation) => (counts[violation.file] ?? 0) > (baseline[violation.file] ?? 0),
  );
}

function main(): void {
  const isUpdatingBaseline = process.argv.includes("--update-baseline");
  const violations = walk(join(ROOT, "packages")).flatMap(scan);

  if (isUpdatingBaseline) {
    const counts = countByFile(violations);
    const sorted = Object.fromEntries(
      Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)),
    );
    writeFileSync(BASELINE_FILE, `${JSON.stringify(sorted, null, 2)}\n`);
    console.log(`[boolean-params] baseline rewritten: ${violations.length} existing violation(s)`);
    return;
  }

  const failures = findBaselineFailures(violations, readBaseline());
  if (failures.length > 0) {
    for (const failure of failures) {
      console.error(`[boolean-params] ${failure.file}:${failure.line} ${failure.message}`);
    }
    console.error(
      `\n${failures.length} boolean flag parameter(s) beyond the baseline (general.md (./docs/rules/general.md) GN-23). Fix them; if you removed existing ones, run \`bun scripts/check/boolean-params.ts --update-baseline\`.`,
    );
    process.exit(1);
  }
  console.log(`[boolean-params] ${violations.length} violation(s), none beyond the baseline`);
}

if (import.meta.main) main();
