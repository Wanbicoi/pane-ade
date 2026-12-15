#!/usr/bin/env bun
/**
 * Enforces the mechanical React rules (not listed in docs/rules/react.md; this
 * check is their source of truth):
 * RC-02 one exported component per file, RC-05 props typed by a named
 * interface instead of an inline object type. Existing violations sit in
 * scripts/check/react-rules.baseline.json and may only shrink: a file may not gain
 * a violation. `--update-baseline` rewrites the baseline from the tree.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";
import { z } from "zod";
import { walkFiles } from "../lib/fs.ts";

const ROOT = join(import.meta.dir, "../..");
const BASELINE_FILE = join(import.meta.dir, "react-rules.baseline.json");
const UPDATE = process.argv.includes("--update-baseline");

interface Violation {
  readonly file: string;
  readonly rule: "RC-02" | "RC-05";
  readonly line: number;
  readonly message: string;
}

function walk(dir: string): string[] {
  return walkFiles(dir, (name) => /\.tsx$/.test(name) && !/\.(test|spec)\.tsx$/.test(name), {
    skip: [".git"],
  });
}

interface Component {
  readonly name: string;
  readonly exported: boolean;
  readonly node: ts.Node;
  readonly firstParam: ts.ParameterDeclaration | undefined;
}

function containsJsx(node: ts.Node): boolean {
  let found = false;
  const visit = (child: ts.Node): void => {
    if (found) return;
    if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child) || ts.isJsxFragment(child)) {
      found = true;
      return;
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

const isPascal = (name: string): boolean => /^[A-Z]/.test(name);

function topLevelComponents(source: ts.SourceFile): Component[] {
  const components: Component[] = [];
  for (const statement of source.statements) {
    const exported =
      ts.canHaveModifiers(statement) &&
      (ts.getModifiers(statement)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false);
    if (ts.isFunctionDeclaration(statement) && statement.name && isPascal(statement.name.text)) {
      if (containsJsx(statement)) {
        components.push({
          name: statement.name.text,
          exported,
          node: statement,
          firstParam: statement.parameters[0],
        });
      }
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        const init = declaration.initializer;
        if (
          ts.isIdentifier(declaration.name) &&
          isPascal(declaration.name.text) &&
          init &&
          (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) &&
          containsJsx(init)
        ) {
          components.push({
            name: declaration.name.text,
            exported,
            node: declaration,
            firstParam: init.parameters[0],
          });
        }
      }
    }
  }
  return components;
}

function lineOf(source: ts.SourceFile, node: ts.Node): number {
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

function check(file: string): Violation[] {
  const path = relative(ROOT, file).split(sep).join("/");
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const components = topLevelComponents(source);
  const violations: Violation[] = [];
  const exported = components.filter((component) => component.exported);
  if (exported.length > 1) {
    violations.push({
      file: path,
      rule: "RC-02",
      line: lineOf(source, exported[1]?.node ?? source),
      message: `exports ${exported.length} components (${exported.map((c) => c.name).join(", ")}); one component per file, named after the file`,
    });
  }
  for (const component of components) {
    const type = component.firstParam?.type;
    if (type && ts.isTypeLiteralNode(type)) {
      violations.push({
        file: path,
        rule: "RC-05",
        line: lineOf(source, type),
        message: `${component.name} types its props inline; declare a named ${component.name}Props interface`,
      });
    }
  }
  return violations;
}

const violations = walk(join(ROOT, "packages")).flatMap(check);
const counts: Record<string, number> = {};
for (const violation of violations) {
  const key = `${violation.rule} ${violation.file}`;
  counts[key] = (counts[key] ?? 0) + 1;
}

if (UPDATE) {
  const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(BASELINE_FILE, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(`[react-rules] baseline rewritten: ${violations.length} existing violation(s)`);
  process.exit(0);
}

const baseline = z
  .record(z.string(), z.number().int().nonnegative())
  .parse(JSON.parse(readFileSync(BASELINE_FILE, "utf8")));
const failures: string[] = [];
for (const violation of violations) {
  const key = `${violation.rule} ${violation.file}`;
  if ((counts[key] ?? 0) > (baseline[key] ?? 0)) {
    failures.push(`${violation.file}:${violation.line} ${violation.rule} ${violation.message}`);
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`[react-rules] ${failure}`);
  console.error(
    `\n${failures.length} violation(s) beyond the baseline (docs/rules/react.md). Fix them; if you removed existing ones, run \`bun scripts/check/react-rules.ts --update-baseline\`.`,
  );
  process.exit(1);
}
const shrunk = Object.keys(baseline).filter((key) => (counts[key] ?? 0) < (baseline[key] ?? 0));
if (shrunk.length > 0) {
  console.log(
    `[react-rules] ${shrunk.length} baseline entr(ies) can shrink; run --update-baseline`,
  );
}
console.log(`[react-rules] ${violations.length} violation(s), none beyond the baseline`);
