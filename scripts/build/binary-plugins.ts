/*
 * The plugin that makes `compiled.ts` (the binary's entry) a program with no repo around it. It answers five
 * imports while a binary is built:
 *   `pane-ade:client-files`  the built client, one embedded file per URL path
 *   `pane-ade:host`          the host modules a pane imports, their export names, and the sources
 *                            of the host packages an editor reads for types
 *   `pane-ade:ripgrep`       the ripgrep of the target platform, and its SHA-256 (`-sha256`)
 *   `@vscode/ripgrep`        `embedded-ripgrep.ts`, which finds no package on disk to look in
 * Generated files are never written: a plugin builds each one in memory, so nothing about a
 * build is tracked and nothing goes stale.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Glob } from "bun";
import { z } from "zod";
import { packSource } from "../../packages/apps/cli/bin/source.ts";
import {
  hostPackageDir,
  hostPackageEntry,
} from "../../packages/kernel/loader/src/host-packages.ts";
import { contractSourcePath } from "../../packages/kernel/loader/src/links.ts";

const paneManifestSchema = z.object({
  name: z.string(),
  exports: z.record(z.string(), z.string()).optional(),
});

const ROOT = join(import.meta.dir, "../..");

interface PluginOptions {
  /** The built client, `packages/apps/client/dist`. */
  readonly clientDist: string;
  /** The ripgrep program of the target platform. */
  readonly ripgrep: string;
  /** The export names of each host module, for the browser stubs. */
  readonly exportNames: Readonly<Record<string, readonly string[]>>;
}

/** The subpaths a package exports, as specifiers (`@pane-ade/core/config`). */
function packageSpecifiers(name: "sdk" | "core", skip: readonly string[]): string[] {
  const manifest = JSON.parse(readFileSync(join(hostPackageDir(name), "package.json"), "utf8"));
  return Object.keys(manifest.exports)
    .filter((key) => !skip.includes(key))
    .map((key) => `@pane-ade/${name}${key.slice(1)}`);
}

/** What a user pane's server and shared code imports from the host: the packages the config folder links, and the contracts. */
function serverModules(): Record<string, string> {
  const contracts = join(ROOT, "packages/contracts/src");
  const modules: Record<string, string> = { kysely: "kysely" };
  // The client entry of the SDK is the browser's, which a pane gets as a stub.
  for (const specifier of [
    ...packageSpecifiers("sdk", ["./client"]),
    ...packageSpecifiers("core", []),
  ]) {
    modules[specifier] = hostPackageEntry(specifier);
  }
  for (const file of readdirSync(contracts)) {
    modules[`@pane-ade/contracts/${file.replace(/\.ts$/, "")}`] = join(contracts, file);
  }
  return modules;
}

const TEST_FILE = /\.test\.tsx?$|test-support/;

const ROOT_CATALOG = z.object({
  workspaces: z.object({ catalog: z.record(z.string(), z.string()) }),
});

// NOTE: A `catalog:` range names the root package.json's catalog, so it resolves only inside the
// workspace. A copied manifest must carry the version itself, or `bun install` cannot place it.
const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;

/** @public A copy of a manifest with each `catalog:` range replaced by its catalog version. */
export function resolveCatalogRefs(
  manifest: Record<string, unknown>,
  catalog: Readonly<Record<string, string>>,
): Record<string, unknown> {
  const resolved: Record<string, unknown> = { ...manifest };
  for (const field of DEPENDENCY_FIELDS) {
    const deps = manifest[field];
    if (typeof deps !== "object" || deps === null) continue;
    resolved[field] = Object.fromEntries(
      Object.entries(deps).map(([name, range]) => {
        if (range !== "catalog:") return [name, range];
        const version = catalog[name];
        if (version === undefined) {
          throw new Error(`${name} is "catalog:" but the root catalog has no entry for it`);
        }
        return [name, version];
      }),
    );
  }
  return resolved;
}

const HOST_MANIFESTS = join(ROOT, "dist", "host-manifests");

/** The manifest a package folder contributes, with its catalog ranges resolved, as a file to read. */
function resolvedManifest(name: string, base: string): string {
  const root = ROOT_CATALOG.parse(JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")));
  const manifest = JSON.parse(readFileSync(join(base, "package.json"), "utf8"));
  const resolved = resolveCatalogRefs(manifest, root.workspaces.catalog);
  mkdirSync(HOST_MANIFESTS, { recursive: true });
  const file = join(HOST_MANIFESTS, `${name.replaceAll("/", "__")}.json`);
  writeFileSync(file, `${JSON.stringify(resolved, null, 2)}\n`);
  return file;
}

/** Adds the files of a package folder that match a pattern, and its `package.json`, to `sources` as `<name>/<file>`. */
function addPackageFiles(
  sources: Record<string, string>,
  name: string,
  base: string,
  pattern: string,
): void {
  for (const file of new Glob(pattern).scanSync({ cwd: base })) {
    const path = file.replaceAll("\\", "/");
    if (!TEST_FILE.test(path)) sources[`${name}/${path}`] = join(base, file);
  }
  sources[`${name}/package.json`] = resolvedManifest(name, base);
}

/**
 * The sources a pane author's tools read for types, by path under `node_modules/`: the host
 * packages, `kysely`, and the contracts (a file for each that re-exports the contract folder of
 * its pane package, which is written too).
 */
function typeSources(): Record<string, string> {
  const sources: Record<string, string> = {};
  const packages = {
    sdk: "packages/sdk",
    core: "packages/kernel/core",
    protocol: "packages/kernel/protocol",
    ui: "packages/kernel/ui",
  };
  for (const [name, dir] of Object.entries(packages)) {
    const base = join(ROOT, dir);
    addPackageFiles(sources, `@pane-ade/${name}`, base, "src/**/*.{ts,tsx}");
  }
  // Only `kysely`, which the program itself answers at runtime: a types-only copy of a package
  // it does not answer (zod, say) would shadow the pane's own install or the runtime's fetch of it.
  const kysely = dirname(Bun.resolveSync("kysely/package.json", hostPackageDir("sdk")));
  addPackageFiles(sources, "kysely", kysely, "**/*.d.{ts,cts,mts}");
  const contracts = join(ROOT, "packages/contracts/src");
  for (const file of readdirSync(contracts)) {
    sources[contractSourcePath(file.replace(/\.ts$/, ""))] = join(contracts, file);
  }
  for (const pane of readdirSync(join(ROOT, "packages/panes"))) {
    const base = join(ROOT, "packages/panes", pane);
    const manifest = paneManifestSchema.parse(
      JSON.parse(readFileSync(join(base, "package.json"), "utf8")),
    );
    const contract = manifest.exports?.["./contract"];
    if (contract === undefined) continue;
    const folder = dirname(contract).replace(/^\.\//, "");
    addPackageFiles(sources, manifest.name, base, `${folder}/**/*.ts`);
  }
  return sources;
}

function clientFilesModule(dist: string): string {
  const files = [...new Glob("**/*").scanSync({ cwd: dist })].sort();
  const imports = files.map(
    (file, i) => `import f${i} from ${JSON.stringify(join(dist, file))} with { type: "file" };`,
  );
  const entries = files.map(
    (file, i) => `  ${JSON.stringify(`/${file.replaceAll("\\", "/")}`)}: f${i},`,
  );
  return `${imports.join("\n")}\nexport const CLIENT_FILES = {\n${entries.join("\n")}\n};\n`;
}

function hostModule(options: PluginOptions, sources: readonly [string, string][]): string {
  const modules = Object.entries(serverModules());
  const imports = [
    ...modules.map(([, file], i) => `import * as m${i} from ${JSON.stringify(file)};`),
    ...sources.map((_, i) => `import s${i} from ${JSON.stringify(`pane-ade:source:${i}`)};`),
  ];
  const moduleEntries = modules.map(([specifier], i) => `    ${JSON.stringify(specifier)}: m${i},`);
  const sourceEntries = sources.map(([path], i) => `    ${JSON.stringify(path)}: s${i},`);
  return `${imports.join("\n")}
export const HOST = {
  modules: {
${moduleEntries.join("\n")}
  },
  exportNames: ${JSON.stringify(options.exportNames)},
  sources: {
${sourceEntries.join("\n")}
  },
};
`;
}

/** The SHA-256 of a file, in hex. */
export function fileSha256(path: string): string {
  return new Bun.CryptoHasher("sha256").update(readFileSync(path)).digest("hex");
}

/**
 * Answers `pane-ade:ripgrep` (the program) and `pane-ade:ripgrep-sha256` (the SHA-256 the program
 * checks the unpacked file against, which is `sha256`).
 */
export function ripgrepPlugin(ripgrep: string, sha256: string): Bun.BunPlugin {
  return {
    name: "pane-ade-ripgrep",
    setup(build) {
      build.onResolve({ filter: /^pane-ade:ripgrep$/ }, () => ({ path: ripgrep }));
      build.onResolve({ filter: /^pane-ade:ripgrep-sha256$/ }, (args) => ({
        path: args.path,
        namespace: "pane-ade-ripgrep",
      }));
      build.onLoad({ filter: /.*/, namespace: "pane-ade-ripgrep" }, () => ({
        loader: "js",
        contents: `export default ${JSON.stringify(sha256)};`,
      }));
    },
  };
}

export function binaryPlugin(options: PluginOptions): Bun.BunPlugin {
  const sources = Object.entries(typeSources());
  return {
    name: "pane-ade-binary",
    setup(build) {
      build.onResolve({ filter: /^@vscode\/ripgrep$/ }, () => ({
        path: join(import.meta.dir, "embedded-ripgrep.ts"),
      }));
      // A `with { type: "file" }` import of a TypeScript file is still a module, so a source is
      // made a file by its loader instead, under a name that does not end in `.ts`.
      build.onResolve({ filter: /^pane-ade:source:/ }, (args) => ({
        path: args.path,
        namespace: "pane-ade-source",
      }));
      build.onLoad({ filter: /.*/, namespace: "pane-ade-source" }, (args) => ({
        loader: "file",
        contents: readFileSync(sources[Number(args.path.split(":")[2])]?.[1] ?? ""),
      }));
      // The program's own source, for `pane-ade ref source`: one archive file, see `packSource`.
      build.onResolve({ filter: /^pane-ade:source$/ }, (args) => ({
        path: args.path,
        namespace: "pane-ade-source-archive",
      }));
      build.onLoad({ filter: /.*/, namespace: "pane-ade-source-archive" }, () => ({
        loader: "file",
        contents: packSource(ROOT),
      }));
      ripgrepPlugin(options.ripgrep, fileSha256(options.ripgrep)).setup(build);
      build.onResolve({ filter: /^pane-ade:(client-files|host)$/ }, (args) => ({
        path: args.path,
        namespace: "pane-ade",
      }));
      build.onLoad({ filter: /.*/, namespace: "pane-ade" }, (args) => ({
        loader: "js",
        contents:
          args.path === "pane-ade:client-files"
            ? clientFilesModule(options.clientDist)
            : hostModule(options, sources),
      }));
    },
  };
}
