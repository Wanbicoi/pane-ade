#!/usr/bin/env bun
/**
 * Enforces TS-04 (no `as` conversions for control flow) and TS-30 (caught errors
 * are `unknown` until narrowed) mechanically:
 *
 * - every `expr as T` / `<T>expr` except `as const` (and `satisfies`, a different
 *   node) is a violation;
 * - a `.catch((error: T) => ...)` or `catch (error: T)` annotation where `T` is
 *   not `unknown` is a violation.
 *
 * Test files (`*.test.ts`, `*.test.tsx`, `*.spec.*`, `test-support.*`) and
 * declarations are ignored: they assert on shapes and mock boundaries, and the
 * rule targets production code. There is no baseline: any violation fails.
 *
 * The only escape is an adjacent, documented exception with an exit condition:
 *
 *   // rules: TS-04 exception — vendor typings are wrong; remove when @vendor/lib
 *   // ships the fixed .d.ts (tracked in #1234).
 *   const raw = payload as VendorPayload;
 *
 * Use `rules: TS-30 exception` for a caught-error annotation.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { basename } from "pathe";
import ts from "typescript";

const ROOT = join(import.meta.dir, "../..");
const ROOTS = ["packages", "scripts"];
const SKIP_DIRS = new Set(["node_modules", "dist", ".git", "coverage"]);
const EXCEPTION_PATTERN =
  /^rules:\s*(TS-\d\d)\s+exception\s*[—–-]\s*(.+?)\s*;\s*remove when\s+(.+)$/s;

/** @public */
export type CastRule = "TS-04" | "TS-30";

/** @public */
export interface CastViolation {
  readonly file: string;
  readonly rule: CastRule;
  readonly line: number;
  readonly column: number;
  readonly message: string;
}

interface Comment {
  readonly startLine: number;
  readonly endLine: number;
  readonly text: string;
}

type ExceptionCheck = "none" | "ok" | "malformed";

export function isIgnoredPath(path: string): boolean {
  const name = basename(path);
  if (name.endsWith(".d.ts")) return true;
  return /\.(test|spec)\.(ts|tsx)$/.test(name) || /^test-support\.(ts|tsx)$/.test(name);
}

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) files.push(...walk(join(dir, entry.name)));
      continue;
    }
    if (!entry.isFile() || !/\.(ts|tsx)$/.test(entry.name)) continue;
    const path = join(dir, entry.name);
    if (!isIgnoredPath(path)) files.push(path);
  }
  return files;
}

function commentsIn(source: ts.SourceFile): Comment[] {
  const found: Comment[] = [];
  const seen = new Set<number>();
  const collect = (ranges: readonly ts.CommentRange[] | undefined): void => {
    for (const range of ranges ?? []) {
      if (seen.has(range.pos)) continue;
      seen.add(range.pos);
      found.push({
        startLine: source.getLineAndCharacterOfPosition(range.pos).line + 1,
        endLine: source.getLineAndCharacterOfPosition(range.end).line + 1,
        text: source.text.slice(range.pos, range.end),
      });
    }
  };
  const visit = (node: ts.Node): void => {
    collect(ts.getLeadingCommentRanges(source.text, node.getFullStart()));
    collect(ts.getTrailingCommentRanges(source.text, node.getEnd()));
    ts.forEachChild(node, visit);
  };
  visit(source);
  found.sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine);

  const comments: Comment[] = [];
  for (const comment of found) {
    const previous = comments.at(-1);
    // A `//` exception may wrap onto the next line; treat consecutive lines as one comment.
    if (
      previous?.text.startsWith("//") &&
      comment.text.startsWith("//") &&
      comment.startLine === previous.endLine + 1
    ) {
      comments[comments.length - 1] = {
        startLine: previous.startLine,
        endLine: comment.endLine,
        text: `${previous.text}\n${comment.text}`,
      };
      continue;
    }
    comments.push(comment);
  }
  return comments;
}

function normalizeComment(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      line
        .trim()
        .replace(/^\/\/+/, "")
        .replace(/^\/\*+/, "")
        .replace(/\*+\/$/, "")
        .replace(/^\*+\s?/, ""),
    )
    .join(" ")
    .trim();
}

function adjacentComments(
  source: ts.SourceFile,
  comments: readonly Comment[],
  node: ts.Node,
): Comment[] {
  const startLine = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const endLine = source.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
  return comments.filter(
    (comment) => comment.endLine >= startLine - 1 && comment.startLine <= endLine,
  );
}

function exceptionFor(
  source: ts.SourceFile,
  comments: readonly Comment[],
  node: ts.Node,
  rule: CastRule,
): ExceptionCheck {
  let result: ExceptionCheck = "none";
  for (const comment of adjacentComments(source, comments, node)) {
    const text = normalizeComment(comment.text);
    if (!text.startsWith("rules:")) continue;
    const match = EXCEPTION_PATTERN.exec(text);
    if (match?.[1] === rule && match[2] && match[3]) return "ok";
    if (text.includes(`${rule} exception`)) result = "malformed";
  }
  return result;
}

function lineOf(source: ts.SourceFile, node: ts.Node): { line: number; column: number } {
  const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
  return { line: line + 1, column: character + 1 };
}

function isConstAssertion(node: ts.AsExpression, source: ts.SourceFile): boolean {
  return node.type.getText(source) === "const";
}

function untypedCaughtError(
  source: ts.SourceFile,
  node: ts.CallExpression | ts.CatchClause,
): string | undefined {
  const parameters = ts.isCatchClause(node)
    ? node.variableDeclaration
      ? [node.variableDeclaration]
      : []
    : node.arguments.flatMap((argument) => {
        const unwrapped = ts.isParenthesizedExpression(argument) ? argument.expression : argument;
        return ts.isArrowFunction(unwrapped) || ts.isFunctionExpression(unwrapped)
          ? unwrapped.parameters
          : [];
      });
  for (const parameter of parameters.slice(0, 1)) {
    const type = parameter.type?.getText(source);
    if (type !== undefined && type !== "unknown") return type;
  }
  return undefined;
}

function isCatchCall(node: ts.CallExpression): boolean {
  return ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "catch";
}

export function findViolations(source: ts.SourceFile, file: string): CastViolation[] {
  const comments = commentsIn(source);
  const violations: CastViolation[] = [];

  const report = (node: ts.Node, rule: CastRule, message: string): void => {
    const exception = exceptionFor(source, comments, node, rule);
    if (exception === "ok") return;
    const note =
      exception === "malformed"
        ? ` (malformed ${rule} exception; expected \`// rules: ${rule} exception — <why>; remove when <condition>\`)`
        : "";
    violations.push({ file, rule, ...lineOf(source, node), message: `${message}${note}` });
  };

  const visit = (node: ts.Node): void => {
    if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {
      if (!ts.isAsExpression(node) || !isConstAssertion(node, source)) {
        report(node, "TS-04", `converts with \`as ${node.type.getText(source)}\``);
      }
    } else if (ts.isCallExpression(node) && isCatchCall(node)) {
      const type = untypedCaughtError(source, node);
      if (type !== undefined) {
        report(node, "TS-30", `annotates a caught error as \`${type}\`; catch is \`unknown\``);
      }
    } else if (ts.isCatchClause(node)) {
      const type = untypedCaughtError(source, node);
      if (type !== undefined) {
        report(node, "TS-30", `annotates a caught error as \`${type}\`; catch is \`unknown\``);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  return violations;
}

function main(): void {
  const violations = ROOTS.flatMap((root) => walk(join(ROOT, root))).flatMap((path) => {
    const source = ts.createSourceFile(
      path,
      readFileSync(path, "utf8"),
      ts.ScriptTarget.Latest,
      true,
      path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    return findViolations(source, relative(ROOT, path).split(sep).join("/"));
  });

  for (const violation of violations) {
    console.error(
      `[casts] ${violation.file}:${violation.line}:${violation.column} ${violation.rule} ${violation.message}`,
    );
  }
  if (violations.length > 0) {
    console.error(
      `\n${violations.length} cast violation(s). Fix them (docs/rules/typescript.md TS-04, TS-30) or add a documented exception.`,
    );
    process.exit(1);
  }
  console.log("[casts] no violations");
}

if (import.meta.main) main();
