#!/usr/bin/env bun
import { readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import ts from "typescript";
import { runCaptured } from "../lib/process.ts";

const ROOT = join(import.meta.dir, "../..");
const DEPRECATED_CODES = new Set([6385, 6387]);

const CONFIG_NAMES = ["tsconfig.json", "tsconfig.client.json"];

/** NOTE: `Program` carries this internal method at runtime but not in its public type. */
interface DiagnosticProgram extends ts.Program {
  getSuggestionDiagnostics(sourceFile: ts.SourceFile): readonly ts.Diagnostic[];
}

function configsIn(dir: string): string[] {
  return CONFIG_NAMES.map((name) => join(dir, name));
}

const configs = readdirSync(join(ROOT, "packages"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap((group) => {
    const groupDir = join(ROOT, "packages", group.name);
    const nested = readdirSync(groupDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) => configsIn(join(groupDir, entry.name)));
    return [...configsIn(groupDir), ...nested];
  })
  .filter((path) => ts.sys.fileExists(path));

function checkConfig(configPath: string): number {
  let findings = 0;
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error) {
    console.error(ts.flattenDiagnosticMessageText(config.error.messageText, "\n"));
    return findings + 1;
  }

  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, dirname(configPath));
  // rules: TS-04 exception — TypeScript's `Program` exposes
  // HACK: `getSuggestionDiagnostics` at runtime but omits it from the public type;
  // remove when the compiler publishes it.
  const program = ts.createProgram(parsed.fileNames, {
    ...parsed.options,
    incremental: false,
  }) as DiagnosticProgram;

  for (const fileName of parsed.fileNames) {
    const sourceFile = program.getSourceFile(fileName);
    if (!sourceFile || sourceFile.isDeclarationFile) continue;

    for (const diagnostic of program.getSuggestionDiagnostics(sourceFile)) {
      if (!DEPRECATED_CODES.has(diagnostic.code) || diagnostic.start === undefined) continue;
      const { line, character } = sourceFile.getLineAndCharacterOfPosition(diagnostic.start);
      const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
      console.log(`${relative(ROOT, sourceFile.fileName)}:${line + 1}:${character + 1} ${message}`);
      findings += 1;
    }
  }
  return findings;
}

const singleIndex = process.argv.indexOf("--config");
const singleConfig = singleIndex === -1 ? undefined : process.argv[singleIndex + 1];

if (singleConfig) {
  // NOTE: Worker mode: one program per process, so the configs check in parallel.
  process.exit(checkConfig(singleConfig) > 0 ? 1 : 0);
}

// NOTE: Each config builds and fully re-checks its own TS program, which dominates the
// runtime when done serially. Cap the pool: a program holds a few hundred MB.
const WORKERS = Math.min(4, navigator.hardwareConcurrency ?? 2);
let findings = 0;
let next = 0;

async function worker(): Promise<void> {
  while (next < configs.length) {
    const configPath = configs[next];
    next += 1;
    if (configPath === undefined) return;
    const { ok, stdout, stderr } = await runCaptured([
      "bun",
      import.meta.path,
      "--config",
      configPath,
    ]);
    if (!ok) findings += Math.max(1, stdout.split("\n").filter(Boolean).length);
    if (stdout) process.stdout.write(stdout);
    if (stderr) process.stderr.write(stderr);
  }
}

await Promise.all(Array.from({ length: WORKERS }, worker));

if (findings > 0) {
  console.error(`\nfound ${findings} deprecated usage(s)`);
  process.exit(1);
}
console.log("no deprecated symbol usage found");
