import { dirname, resolve } from "node:path";
import { embeddedHost } from "./embedded.ts";
import { hostPackageEntry } from "./host-packages.ts";

/*
 * NOTE: Modules a user's client bundle must share with the host instead of bundling
 * its own copy: two Reacts break hooks and context, and a second `@pane-ade/ui`
 * would own a second store. The bundler leaves these as bare imports, an
 * import map in the shell's index.html points each at a stub module served
 * from `/api/user-panes/_host/`, and the stub re-exports the host's live module.
 */
export const HOST_MODULES = [
  "react",
  "react/jsx-runtime",
  "react-dom",
  "react-dom/client",
  "@pane-ade/ui",
  "@pane-ade/sdk",
  "@pane-ade/sdk/client",
] as const;

type HostModule = (typeof HOST_MODULES)[number];

const HOST_URL_PREFIX = "/api/user-panes/_host/";

/** @public Checked against the shell import map in tests. */
export function hostModuleFile(specifier: string): string {
  return `${specifier.replace(/^@/, "").replaceAll("/", "__")}.js`;
}

/** @public Checked against the shell import map in tests. */
export function hostImportMap(): Record<string, string> {
  return Object.fromEntries(
    HOST_MODULES.map((specifier) => [specifier, `${HOST_URL_PREFIX}${hostModuleFile(specifier)}`]),
  );
}

export function hostModuleFromFile(file: string): HostModule | null {
  return HOST_MODULES.find((specifier) => hostModuleFile(specifier) === file) ?? null;
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

// @unit loader.export-names List the value exports of a TypeScript module without loading it
// Scans the source, following relative `export *` re-exports. Used for
// host modules that cannot be imported on the server (the browser kernel).
async function sourceExportNames(entry: string, seen = new Set<string>()): Promise<string[]> {
  const file = resolve(entry);
  if (seen.has(file)) return [];
  seen.add(file);
  const source = await Bun.file(file).text();
  const transpiler = new Bun.Transpiler({ loader: file.endsWith("x") ? "tsx" : "ts" });
  const names = new Set(transpiler.scan(source).exports);
  for (const match of source.matchAll(/export\s+\*\s+from\s+["'](\.[^"']+)["']/g)) {
    const target = match[1];
    if (target === undefined) continue;
    for (const name of await sourceExportNames(resolve(dirname(file), target), seen)) {
      names.add(name);
    }
  }
  return [...names];
}

/** @public Also run when a binary is built, to list the names it cannot scan from sources. */
export async function exportNamesOf(specifier: HostModule): Promise<string[]> {
  const embedded = embeddedHost()?.exportNames[specifier];
  if (embedded) return [...embedded];
  if (specifier.startsWith("@pane-ade/")) {
    return sourceExportNames(hostPackageEntry(specifier));
  }
  // rules: TS-04 exception — the specifier names an installed host module, so
  // its exports are only known at runtime; remove when host modules publish a
  // typed export list.
  const module = (await import(specifier)) as Record<string, unknown>;
  return Object.keys(module);
}

const stubCache = new Map<HostModule, string>();

// @unit loader.host-stub Build the stub module that re-exports a live host module
// The shell registers each host module on `globalThis.__ADE_HOST__`
// before any pane loads; the stub reads it back and re-exports every name,
// so a pane's `import { useState } from "react"` gets the host's React.
export async function hostModuleStub(specifier: HostModule): Promise<string> {
  const cached = stubCache.get(specifier);
  if (cached !== undefined) return cached;
  const names = (await exportNamesOf(specifier)).filter(
    (name) => name !== "default" && IDENTIFIER.test(name),
  );
  const lines = [
    `const host = globalThis.__ADE_HOST__;`,
    `if (!host || !host[${JSON.stringify(specifier)}]) throw new Error("pane-ade host module missing: ${specifier}");`,
    `const m = host[${JSON.stringify(specifier)}];`,
    `export default m.default ?? m;`,
    ...names.map((name) => `export const ${name} = m.${name};`),
  ];
  const stub = `${lines.join("\n")}\n`;
  stubCache.set(specifier, stub);
  return stub;
}
