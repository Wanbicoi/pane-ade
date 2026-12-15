#!/usr/bin/env bun
/**
 * Enforces RC-43 (docs/rules/react.md): a pane renders its controls with
 * `Button`, `Input`, `Toggle` and `Checkbox` from `@pane-ade/ui`. A raw
 * `<button>`, `<input>`, `<select>` or `<textarea>` is allowed only with its
 * own pane-specific `data-pane-ade-slot` (a tab, a list row), which every
 * example theme then styles. These fail:
 *   - a raw control with no `data-pane-ade-slot` (a spread does not count),
 *   - a raw `button` or `input` that sets the shared `button` or `input` slot,
 *   - a raw `<input type="checkbox">`, which `Checkbox` replaces.
 * Existing violations sit in scripts/check/raw-controls.baseline.json and may
 * only shrink. `--update-baseline` rewrites the baseline from the tree.
 *
 * Usage: `bun scripts/check/raw-controls.ts`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";
import { z } from "zod";
import { walkFiles } from "../lib/fs.ts";

const ROOT = join(import.meta.dir, "../..");
const BASELINE_FILE = join(import.meta.dir, "raw-controls.baseline.json");
const SCAN = ["packages", join("docs", "examples")] as const;
const RAW = new Set(["button", "input", "select", "textarea"]);
const SHARED_SLOT: Readonly<Record<string, string>> = { button: "button", input: "input" };

/** @public One raw control that RC-43 rejects. */
export interface RawControl {
  readonly line: number;
  readonly message: string;
}

function attribute(element: ts.JsxOpeningLikeElement, name: string): ts.JsxAttribute | undefined {
  for (const attr of element.attributes.properties) {
    if (ts.isJsxAttribute(attr) && attr.name.getText() === name) return attr;
  }
  return undefined;
}

function literal(attr: ts.JsxAttribute | undefined): string | undefined {
  const init = attr?.initializer;
  if (init && ts.isStringLiteral(init)) return init.text;
  if (init && ts.isJsxExpression(init) && init.expression) {
    const expr = init.expression;
    if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
  }
  return undefined;
}

/** @public Every raw control in `text` that RC-43 rejects. */
export function rawControls(text: string, fileName = "file.tsx"): RawControl[] {
  const source = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: RawControl[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText();
      if (RAW.has(tag)) {
        const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        const slotAttr = attribute(node, "data-pane-ade-slot");
        const slot = literal(slotAttr);
        if (tag === "input" && literal(attribute(node, "type")) === "checkbox") {
          found.push({
            line,
            message: "raw <input type=checkbox>; use Checkbox from @pane-ade/ui",
          });
        } else if (slotAttr === undefined) {
          found.push({
            line,
            message: `raw <${tag}> with no data-pane-ade-slot; use the @pane-ade/ui primitive or give it a pane slot`,
          });
        } else if (slot !== undefined && slot === SHARED_SLOT[tag]) {
          found.push({
            line,
            message: `raw <${tag}> sets the shared "${slot}" slot; use the @pane-ade/ui primitive`,
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function files(): string[] {
  return SCAN.flatMap((dir) =>
    walkFiles(join(ROOT, dir), (name) => /\.tsx$/.test(name) && !/\.(test|spec)\.tsx$/.test(name)),
  );
}

function main(): void {
  const found = files().flatMap((path) => {
    const file = relative(ROOT, path).split(sep).join("/");
    return rawControls(readFileSync(path, "utf8"), path).map((control) => ({ file, ...control }));
  });
  const counts: Record<string, number> = {};
  for (const item of found) counts[item.file] = (counts[item.file] ?? 0) + 1;

  if (process.argv.includes("--update-baseline")) {
    const sorted = Object.fromEntries(
      Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)),
    );
    writeFileSync(BASELINE_FILE, `${JSON.stringify(sorted, null, 2)}\n`);
    console.log(`[raw-controls] baseline rewritten: ${found.length} existing violation(s)`);
    return;
  }

  const baseline = z
    .record(z.string(), z.number().int().nonnegative())
    .parse(JSON.parse(readFileSync(BASELINE_FILE, "utf8")));
  const failures = found.filter((item) => (counts[item.file] ?? 0) > (baseline[item.file] ?? 0));
  if (failures.length > 0) {
    for (const item of failures)
      console.error(`[raw-controls] ${item.file}:${item.line} ${item.message}`);
    console.error(
      "\n[raw-controls] RC-43 (docs/rules/react.md): use Button, Input, Toggle or Checkbox from @pane-ade/ui. If you removed existing ones, run `bun scripts/check/raw-controls.ts --update-baseline`.",
    );
    process.exit(1);
  }
  const shrunk = Object.keys(baseline).filter(
    (file) => (counts[file] ?? 0) < (baseline[file] ?? 0),
  );
  if (shrunk.length > 0) {
    console.log(
      `[raw-controls] ${shrunk.length} baseline entr(ies) can shrink; run --update-baseline`,
    );
  }
  console.log(`[raw-controls] ${found.length} raw control(s), none beyond the baseline`);
}

if (import.meta.main) main();
