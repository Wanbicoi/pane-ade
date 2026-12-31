/*
 * Read the pane API from the compiler: for each entry point a pane imports, every export with its
 * declaration as `tsc` would emit it (no bodies, no comments). The declarations an export names in
 * this repository's packages are written once per entry point beside the exports, so a new field
 * on a type, in any file, shows as a change to that declaration. A type from an installed library
 * is named, not read.
 */
import { basename, dirname, join, relative } from "pathe";
import ts from "typescript";
import { z } from "zod";
import { declarationKey, type Surface, surfaceKey } from "./pane-api-diff.ts";
import { sortedEnumMembers } from "./pane-api-enums.ts";

const ROOT = join(import.meta.dir, "../..");

/** The package paths a pane imports, with the file each resolves to. */
const ENTRIES: ReadonlyArray<readonly [string, string]> = [
  ["@pane-ade/sdk", "packages/sdk/src/shared/index.ts"],
  ["@pane-ade/sdk/client", "packages/sdk/src/client/index.ts"],
  ["@pane-ade/sdk/server", "packages/sdk/src/server/index.ts"],
  ["@pane-ade/ui", "packages/kernel/ui/src/index.ts"],
];

const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });

const packageExports = z.object({
  name: z.string(),
  exports: z.record(z.string(), z.unknown()),
});

/**
 * Each workspace package import to its source file. Resolved through `node_modules` a workspace
 * package is a library to the compiler, which emits no declarations for it; mapped to its source
 * it is part of the program, so the types a pane takes from `@pane-ade/core` are read too.
 */
function workspacePaths(): Record<string, string[]> {
  const paths: Record<string, string[]> = {};
  const manifests = new Bun.Glob("packages/**/package.json").scanSync({ cwd: ROOT });
  for (const manifest of manifests) {
    if (manifest.includes("node_modules")) continue;
    const dir = join(ROOT, dirname(manifest));
    const parsed = packageExports.safeParse(
      JSON.parse(ts.sys.readFile(join(ROOT, manifest)) ?? ""),
    );
    if (!parsed.success || !parsed.data.name.startsWith("@pane-ade/")) continue;
    for (const [subpath, target] of Object.entries(parsed.data.exports)) {
      if (typeof target === "string") paths[join(parsed.data.name, subpath)] = [join(dir, target)];
    }
  }
  return paths;
}

function compilerOptions(): ts.CompilerOptions {
  const configPath = join(ROOT, "packages/kernel/ui/tsconfig.json");
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, dirname(configPath));
  return {
    ...parsed.options,
    paths: workspacePaths(),
    noEmit: false,
    incremental: false,
    declaration: true,
    emitDeclarationOnly: true,
    removeComments: true,
  };
}

/** The names a top-level declaration statement introduces. */
function declaredNames(statement: ts.Statement): string[] {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap((declaration) =>
      ts.isIdentifier(declaration.name) ? [declaration.name.text] : [],
    );
  }
  if (
    ts.isFunctionDeclaration(statement) ||
    ts.isClassDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement) ||
    ts.isEnumDeclaration(statement) ||
    ts.isModuleDeclaration(statement)
  ) {
    return statement.name && ts.isIdentifier(statement.name) ? [statement.name.text] : [];
  }
  return [];
}

function identifiersIn(node: ts.Node, into: Set<string>): void {
  if (ts.isIdentifier(node)) into.add(node.text);
  ts.forEachChild(node, (child) => identifiersIn(child, into));
}

/** `zod` or `@trpc/server`: the package a file under `node_modules` belongs to; a compiler library file by its name. */
function packageOf(fileName: string): string {
  const inPackages = fileName.split("node_modules/");
  const rest = inPackages.at(-1) ?? fileName;
  if (inPackages.length === 1) return basename(fileName);
  const parts = rest.split("/");
  return parts[0]?.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? rest);
}

/** A file's path in one spelling, so the same file has one key on every platform. */
function samePath(file: string): string {
  return file.replaceAll("\\", "/").replace(/^[a-zA-Z]:/, (drive) => drive.toLowerCase());
}

/** A name in one of the program's emitted declaration files. */
interface Located {
  readonly file: ts.SourceFile;
  readonly name: string;
}

/** The emitted declarations of the program, read as source files, and the imports between them. */
class EmittedDeclarations {
  private readonly parsed = new Map<string, ts.SourceFile>();
  private readonly names = new Map<ts.SourceFile, Map<string, ts.Statement[]>>();

  private readonly emitted: ReadonlyMap<string, string>;

  constructor(
    emitted: ReadonlyMap<string, string>,
    private readonly options: ts.CompilerOptions,
  ) {
    // Windows paths reach `tsc` and the checker in different spellings (slashes, drive case).
    this.emitted = new Map([...emitted].map(([name, text]) => [samePath(name), text]));
  }

  /** The declarations `tsc` emitted for a source file, or undefined when it emitted none. */
  of(source: string): ts.SourceFile | undefined {
    const text = this.emitted.get(samePath(source.replace(/\.tsx?$/, ".d.ts")));
    if (text === undefined) return undefined;
    if (!this.parsed.has(source)) {
      this.parsed.set(source, ts.createSourceFile(source, text, ts.ScriptTarget.ESNext, true));
    }
    return this.parsed.get(source);
  }

  private statementsNamed(file: ts.SourceFile): Map<string, ts.Statement[]> {
    const known = this.names.get(file);
    if (known) return known;
    const byName = new Map<string, ts.Statement[]>();
    for (const statement of file.statements) {
      for (const declared of declaredNames(statement)) {
        byName.set(declared, [...(byName.get(declared) ?? []), statement]);
      }
    }
    this.names.set(file, byName);
    return byName;
  }

  /** Where a name that `file` imports, or re-exports from another module, is declared. */
  private follow(file: ts.SourceFile, local: string): Located | null {
    for (const statement of file.statements) {
      const specifier =
        (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) &&
        statement.moduleSpecifier &&
        ts.isStringLiteral(statement.moduleSpecifier)
          ? statement.moduleSpecifier.text
          : null;
      const bindings = ts.isImportDeclaration(statement)
        ? statement.importClause?.namedBindings
        : ts.isExportDeclaration(statement)
          ? statement.exportClause
          : undefined;
      const named =
        bindings && (ts.isNamedImports(bindings) || ts.isNamedExports(bindings))
          ? bindings.elements
          : undefined;
      if (specifier === null || !named) continue;
      const element = named.find((candidate) => candidate.name.text === local);
      if (!element) continue;
      const resolved = ts.resolveModuleName(specifier, file.fileName, this.options, ts.sys);
      const target = resolved.resolvedModule;
      if (!target || target.isExternalLibraryImport) return null;
      const next = this.of(target.resolvedFileName);
      return next ? { file: next, name: (element.propertyName ?? element.name).text } : null;
    }
    return null;
  }

  /**
   * The declarations of `start`, and, apart, those of every name they use that this repository
   * declares, each under `<file>#<name>`.
   */
  collect(start: Located): { own: string; used: Map<string, string> } {
    const groups = new Map<string, { file: ts.SourceFile; statements: ts.Statement[] }>();
    const taken = new Set<ts.Statement>();
    const seen = new Set<string>();
    const queue = [start];
    for (const next of queue) {
      const id = `${relative(ROOT, next.file.fileName)}#${next.name}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const statements = this.statementsNamed(next.file).get(next.name);
      if (!statements) {
        const via = this.follow(next.file, next.name);
        if (via) queue.push(via);
        continue;
      }
      groups.set(id, { file: next.file, statements });
      for (const statement of statements) {
        if (taken.has(statement)) continue;
        taken.add(statement);
        const used = new Set<string>();
        identifiersIn(statement, used);
        for (const name of used) queue.push({ file: next.file, name });
      }
    }
    const ownId = `${relative(ROOT, start.file.fileName)}#${start.name}`;
    const print = (group: { file: ts.SourceFile; statements: ts.Statement[] }): string =>
      [...group.statements]
        .sort((a, b) => a.pos - b.pos)
        .map((statement) =>
          printer
            .printNode(ts.EmitHint.Unspecified, sortedEnumMembers(statement), group.file)
            .trim(),
        )
        .join("\n");
    const used = new Map<string, string>();
    for (const [id, group] of groups) if (id !== ownId) used.set(id, print(group));
    const own = groups.get(ownId);
    return { own: own ? print(own) : "", used };
  }
}

// The pane API as the compiler sees it: what a pane can import, as declarations only.
export function paneSurface(): Surface {
  const options = compilerOptions();
  const program = ts.createProgram(
    ENTRIES.map(([, file]) => join(ROOT, file)),
    options,
  );
  const emitted = new Map<string, string>();
  program.emit(
    undefined,
    (fileName, text) => {
      emitted.set(fileName, text);
    },
    undefined,
    true,
  );
  const declarations = new EmittedDeclarations(emitted, options);
  const checker = program.getTypeChecker();

  const surface: Record<string, string> = {};
  for (const [entry, file] of ENTRIES) {
    const entryFile = program.getSourceFile(join(ROOT, file));
    const moduleSymbol = entryFile && checker.getSymbolAtLocation(entryFile);
    if (!moduleSymbol) throw new Error(`${file} is not a module`);
    for (const exported of checker.getExportsOfModule(moduleSymbol)) {
      const target =
        exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
      const own = new Set<string>();
      const uses = new Set<string>();
      for (const declaration of target.declarations ?? []) {
        const source = declaration.getSourceFile();
        const emittedFile = source.isDeclarationFile ? undefined : declarations.of(source.fileName);
        if (!emittedFile) {
          own.add(`// from ${packageOf(source.fileName)}`);
          continue;
        }
        const found = declarations.collect({ file: emittedFile, name: target.getName() });
        own.add(found.own);
        for (const [id, text] of found.used) {
          uses.add(id);
          surface[declarationKey(entry, id)] = text;
        }
      }
      const used = uses.size > 0 ? [`// uses ${[...uses].sort().join(", ")}`] : [];
      surface[surfaceKey(entry, exported.getName())] = [...own, ...used].join("\n");
    }
  }
  return surface;
}
