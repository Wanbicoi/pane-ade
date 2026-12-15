#!/usr/bin/env bun
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";
import { walkFiles } from "../lib/fs.ts";
import {
  ALLOWED_CONFIG_ACCESS,
  ALLOWED_ENDPOINTS,
  ALLOWED_LITERALS,
  ALLOWED_WORDS,
  type KernelVocabularyException,
} from "./kernel-vocabulary.allowlist.ts";
import { paneWords, wordHits } from "./kernel-words.ts";

const ROOT = join(import.meta.dir, "../..");
const PANES_DIR = join(ROOT, "packages/panes");
const API_PREFIX = "/api/";

const SQL_TABLE_METHODS = new Set([
  "selectFrom",
  "insertInto",
  "updateTable",
  "deleteFrom",
  "createTable",
  "dropTable",
  "alterTable",
]);

interface LiteralHit {
  value: string;
  line: number;
  column: number;
}

interface PaneVocabulary {
  terms: Set<string>;
  nouns: Set<string>;
  termOwners: Map<string, string>;
  configOwners: Map<string, string>;
}

interface PaneFile {
  file: string;
  panePackageId: string;
}

const isSourceFile = (name: string): boolean =>
  /\.(ts|tsx)$/.test(name) && !/\.(test|spec)\.(ts|tsx)$/.test(name);

function walk(dir: string): string[] {
  return walkFiles(dir, isSourceFile, { regularFilesOnly: true });
}

function parse(file: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

function stringValue(node: ts.Node | undefined): string | null {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return null;
}

function propertyName(node: ts.PropertyAssignment): string | null {
  if (
    ts.isIdentifier(node.name) ||
    ts.isStringLiteral(node.name) ||
    ts.isNoSubstitutionTemplateLiteral(node.name)
  ) {
    return node.name.text;
  }
  return null;
}

function isTypeLiteral(node: ts.Node): boolean {
  return node.parent !== undefined && ts.isTypeNode(node.parent);
}

const DESCRIPTIVE_PROPERTIES = new Set(["keywords", "title", "label", "description"]);

function isDescriptiveLiteral(node: ts.Node): boolean {
  let current = node.parent;
  while (current) {
    if (ts.isPropertyAssignment(current)) {
      const name = propertyName(current);
      if (name !== null && DESCRIPTIVE_PROPERTIES.has(name)) return true;
    }
    current = current.parent;
  }
  return false;
}

function isSqlTableArgument(node: ts.Node): boolean {
  const call = node.parent;
  if (!call || !ts.isCallExpression(call) || call.arguments[0] !== node) return false;
  const callee = call.expression;
  return ts.isPropertyAccessExpression(callee) && SQL_TABLE_METHODS.has(callee.name.text);
}

function hitAt(source: ts.SourceFile, node: ts.Node, value: string): LiteralHit {
  const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
  return { value, line: line + 1, column: character + 1 };
}

export function collectLiterals(source: ts.SourceFile): LiteralHit[] {
  const hits: LiteralHit[] = [];
  const visit = (node: ts.Node): void => {
    let value: string | null = null;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      value = node.text;
    } else if (ts.isTemplateExpression(node)) {
      value = node.head.text;
    }
    if (
      value !== null &&
      !isTypeLiteral(node) &&
      !isSqlTableArgument(node) &&
      !isDescriptiveLiteral(node)
    ) {
      hits.push(hitAt(source, node, value));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}

export function vocabularyFromSource(source: ts.SourceFile): string[] {
  const vocabulary = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node)) {
      const name = propertyName(node);
      if (name === "id" || name === "type" || name === "key") {
        const value = stringValue(node.initializer);
        if (value) vocabulary.add(value);
      }
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "emptyPaneDefinition"
    ) {
      const value = stringValue(node.arguments[0]);
      if (value) vocabulary.add(value);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...vocabulary];
}

/**
 * The pane types a file defines: the first argument of `emptyPaneDefinition`.
 * @public
 */
export function paneTypesFromSource(source: ts.SourceFile): string[] {
  const types: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "emptyPaneDefinition"
    ) {
      const value = stringValue(node.arguments[0]);
      if (value) types.push(value);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return types;
}

export function configKeysFromSource(source: ts.SourceFile): string[] {
  const keys = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && propertyName(node) === "key") {
      const value = stringValue(node.initializer);
      if (value) keys.add(value);
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "sectionFromSchema" &&
      node.arguments.length > 0
    ) {
      const value = stringValue(node.arguments[0]);
      if (value) keys.add(value);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...keys];
}

function configTarget(node: ts.Expression, source: ts.SourceFile): boolean {
  const text = node.getText(source);
  return /(?:^|\.)config$/.test(text) || /(?:^|\.)sections$/.test(text);
}

export function configAccessHits(source: ts.SourceFile): LiteralHit[] {
  const hits: LiteralHit[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && configTarget(node.expression, source)) {
      hits.push(hitAt(source, node.name, node.name.text));
    } else if (ts.isElementAccessExpression(node) && configTarget(node.expression, source)) {
      const value = stringValue(node.argumentExpression);
      if (value) hits.push(hitAt(source, node.argumentExpression, value));
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isObjectBindingPattern(node.name) &&
      node.initializer !== undefined &&
      configTarget(node.initializer, source)
    ) {
      for (const element of node.name.elements) {
        if (!ts.isBindingElement(element)) continue;
        const name = element.propertyName ?? element.name;
        if (ts.isIdentifier(name) || ts.isStringLiteral(name)) {
          hits.push(hitAt(source, name, name.text));
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}

function declaresConfig(source: ts.SourceFile): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && propertyName(node) === "config") found = true;
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The pane package folders; a folder without a package.json is a removed pane's leftover. */
function paneDirs(): string[] {
  return readdirSync(PANES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .filter((entry) => existsSync(join(PANES_DIR, entry.name, "package.json")))
    .map((entry) => entry.name);
}

function collectPaneVocabulary(): PaneVocabulary {
  const terms = new Set<string>();
  const nouns = new Set<string>();
  const termOwners = new Map<string, string>();
  const configOwners = new Map<string, string>();
  for (const name of paneDirs()) {
    const paneTerms = new Set([name]);
    nouns.add(name);
    const sharedDir = join(PANES_DIR, name, "src/shared");
    const vocabDir = existsSync(sharedDir) ? sharedDir : join(PANES_DIR, name, "src");
    if (existsSync(vocabDir)) {
      for (const file of walk(vocabDir)) {
        const source = parse(file);
        if (existsSync(sharedDir)) {
          for (const term of vocabularyFromSource(source)) paneTerms.add(term);
          for (const type of paneTypesFromSource(source)) nouns.add(type);
        }
        for (const key of configKeysFromSource(source)) {
          const owner = configOwners.get(key);
          if (owner !== undefined && owner !== name) {
            throw new Error(`config section "${key}" is declared by both "${owner}" and "${name}"`);
          }
          configOwners.set(key, name);
        }
      }
    }
    const serverManifest = join(PANES_DIR, name, "src/server/manifest.ts");
    if (existsSync(serverManifest) && declaresConfig(parse(serverManifest))) {
      configOwners.set(name, name);
    }
    for (const term of paneTerms) {
      const owner = termOwners.get(term);
      if (owner !== undefined && owner !== name) {
        throw new Error(`pane vocabulary "${term}" is declared by both "${owner}" and "${name}"`);
      }
      termOwners.set(term, name);
      terms.add(term);
    }
  }
  // NOTE: Config keys moved to apps/composition (schema-only panes): attribute keys
  // matching a pane dir back to that pane so cross-pane config access
  // is still checked.
  const compositionConfig = join(ROOT, "packages/apps/composition/src/server/config/index.ts");
  if (existsSync(compositionConfig)) {
    const source = parse(compositionConfig);
    for (const key of configKeysFromSource(source)) {
      if (termOwners.has(key) && !configOwners.has(key)) configOwners.set(key, key);
    }
  }
  return { terms, nouns, termOwners, configOwners };
}

function kernelFiles(): string[] {
  const files: string[] = [];
  for (const group of ["kernel"]) {
    const groupDir = join(ROOT, "packages", group);
    if (!existsSync(groupDir)) continue;
    for (const entry of readdirSync(groupDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const srcDir = join(groupDir, entry.name, "src");
      if (existsSync(srcDir)) files.push(...walk(srcDir));
    }
  }
  const sdkDir = join(ROOT, "packages/sdk/src");
  if (existsSync(sdkDir)) files.push(...walk(sdkDir));
  const uiDir = join(ROOT, "packages/kernel/ui/src");
  if (existsSync(uiDir)) files.push(...walk(uiDir));
  return files;
}

const APP_COMPOSITION_FILES = new Set([
  "packages/apps/cli/bin/children.generated.ts",
  "packages/apps/cli/bin/children.ts",
  "packages/apps/cli/bin/cli.ts",
  "packages/apps/client/src/boot.ts",
  "packages/apps/server/src/index.ts",
  "packages/apps/server/src/services.ts",
]);

function appFiles(): string[] {
  const files: string[] = [];
  for (const dir of [
    join(ROOT, "packages/apps/client/src"),
    join(ROOT, "packages/apps/server/src"),
    join(ROOT, "packages/apps/cli/bin"),
  ]) {
    if (existsSync(dir)) files.push(...walk(dir));
  }
  return files.filter((file) => !APP_COMPOSITION_FILES.has(repoPath(file)));
}

function paneFiles(): PaneFile[] {
  const files: PaneFile[] = [];
  for (const name of paneDirs()) {
    const srcDir = join(PANES_DIR, name, "src");
    if (!existsSync(srcDir)) continue;
    for (const file of walk(srcDir)) files.push({ file, panePackageId: name });
  }
  return files;
}

export function endpointOf(value: string): string | null {
  if (!value.startsWith(API_PREFIX)) return null;
  return value.split(/[?#]/, 1)[0] ?? value;
}

export function isConstructedPaneLiteral(value: string, terms: ReadonlySet<string>): boolean {
  return value.endsWith(".") && terms.has(value.slice(0, -1));
}

function repoPath(file: string): string {
  return relative(ROOT, file).split(sep).join("/");
}

function exceptionFor(
  exceptions: readonly KernelVocabularyException[],
  file: string,
  value: string,
): KernelVocabularyException | undefined {
  return exceptions.find((entry) => entry.file === file && entry.value === value);
}

function countKey(file: string, value: string): string {
  return `${file}\u0000${value}`;
}

function main(): void {
  const { terms, nouns, configOwners } = collectPaneVocabulary();
  const files = [...kernelFiles(), ...appFiles()];
  const panes = paneFiles();

  if (files.length === 0) {
    console.error("[kernel-vocabulary] no kernel or app files found; check the scan roots");
    process.exit(1);
  }
  if (terms.size === 0 || configOwners.size === 0) {
    console.error("[kernel-vocabulary] no pane vocabulary found; check packages/panes");
    process.exit(1);
  }

  const violations: string[] = [];
  const endpointCounts = new Map<string, number>();
  const literalCounts = new Map<string, number>();
  const configCounts = new Map<string, number>();
  const wordCounts = new Map<string, number>();
  const words = paneWords(nouns);

  for (const file of files) {
    const path = repoPath(file);
    const source = parse(file);
    for (const hit of wordHits(source, words)) {
      const key = countKey(path, hit.word);
      wordCounts.set(key, (wordCounts.get(key) ?? 0) + 1);
      if (!exceptionFor(ALLOWED_WORDS, path, hit.word)) {
        violations.push(
          `${path}:${hit.line}:${hit.column} ${hit.where} names the pane word "${hit.word}"`,
        );
      }
    }
    for (const hit of collectLiterals(source)) {
      const endpoint = endpointOf(hit.value);
      if (endpoint) {
        const key = countKey(path, endpoint);
        endpointCounts.set(key, (endpointCounts.get(key) ?? 0) + 1);
        if (!exceptionFor(ALLOWED_ENDPOINTS, path, endpoint)) {
          violations.push(
            `${path}:${hit.line}:${hit.column} endpoint "${endpoint}" belongs to a pane client`,
          );
        }
      }
      if (terms.has(hit.value) || isConstructedPaneLiteral(hit.value, terms)) {
        const key = countKey(path, hit.value);
        literalCounts.set(key, (literalCounts.get(key) ?? 0) + 1);
        if (!exceptionFor(ALLOWED_LITERALS, path, hit.value)) {
          violations.push(
            `${path}:${hit.line}:${hit.column} literal "${hit.value}" is pane vocabulary`,
          );
        }
      }
    }
  }

  for (const { file, panePackageId } of panes) {
    const path = repoPath(file);
    const source = parse(file);
    for (const hit of configAccessHits(source)) {
      const owner = configOwners.get(hit.value);
      if (owner === undefined || owner === panePackageId) continue;
      const key = countKey(path, hit.value);
      configCounts.set(key, (configCounts.get(key) ?? 0) + 1);
      if (!exceptionFor(ALLOWED_CONFIG_ACCESS, path, hit.value)) {
        violations.push(
          `${path}:${hit.line}:${hit.column} config "${hit.value}" belongs to pane "${owner}"`,
        );
      }
    }
  }

  checkExceptionLimits("endpoint", ALLOWED_ENDPOINTS, endpointCounts, violations);
  checkExceptionLimits("literal", ALLOWED_LITERALS, literalCounts, violations);
  checkExceptionLimits("word", ALLOWED_WORDS, wordCounts, violations);
  checkExceptionLimits("config access", ALLOWED_CONFIG_ACCESS, configCounts, violations);

  if (violations.length > 0) {
    for (const violation of violations) console.error(`[kernel-vocabulary] ${violation}`);
    console.error(
      `\n${violations.length} violation(s). Move the code into the owning pane, or add a justified entry to scripts/check/kernel-vocabulary.allowlist.ts.`,
    );
    process.exit(1);
  }

  console.log(
    `[kernel-vocabulary] ${files.length} kernel+app files, ${panes.length} pane files, ${terms.size} terms, ${configOwners.size} config keys`,
  );
}

function checkExceptionLimits(
  label: string,
  exceptions: readonly KernelVocabularyException[],
  counts: Map<string, number>,
  violations: string[],
): void {
  for (const entry of exceptions) {
    const count = counts.get(countKey(entry.file, entry.value)) ?? 0;
    const max = entry.max ?? 1;
    if (count > max) {
      violations.push(
        `${entry.file} allowlisted ${label} "${entry.value}" ${count} times (max ${max}); raise the limit or move the extra occurrence`,
      );
    }
    if (count === 0) {
      violations.push(
        `${entry.file} allowlisted ${label} "${entry.value}" no longer occurs; remove the stale exception`,
      );
    }
  }
}

if (import.meta.main) main();
