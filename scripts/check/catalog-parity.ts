#!/usr/bin/env bun
/**
 * Keeps the root workspace catalog the single source for shared dependency
 * ranges. Workspace members reference a cataloged dependency as `catalog:`;
 * standalone user-pane templates under `docs/examples/user-panes/` are copied
 * out of the workspace, so they carry literal ranges only: the catalog's
 * range for a cataloged dependency, and never a workspace-relative
 * `catalog:` or `workspace:*` range, which resolves nowhere outside it.
 * Peer dependencies are consumer-facing ranges and are not checked.
 *
 * Usage: `bun scripts/check/catalog-parity.ts`.
 */
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { z } from "zod";
import { walkFiles } from "../lib/fs.ts";
import { readPackageJsonFile } from "../lib/package-json.ts";

const ROOT = join(import.meta.dir, "../..");
const SECTIONS = ["dependencies", "devDependencies"] as const;

/** @public One manifest dependency entry, with the range it declares. */
export interface ManifestDep {
  readonly path: string;
  readonly name: string;
  readonly range: string;
  readonly standalone: boolean;
}

/** @public Failures where a dependency diverges from the catalog, or a standalone template uses a workspace-relative range. */
export function parityFailures(
  catalog: Readonly<Record<string, string>>,
  deps: readonly ManifestDep[],
): string[] {
  const failures: string[] = [];
  for (const dep of deps) {
    if (dep.standalone && (dep.range === "catalog:" || dep.range.startsWith("workspace:"))) {
      failures.push(
        `${dep.path}: ${dep.name} is ${dep.range}, standalone templates carry literal ranges`,
      );
      continue;
    }
    const catalogRange = catalog[dep.name];
    if (catalogRange === undefined) continue;
    if (dep.standalone) {
      if (dep.range !== catalogRange) {
        failures.push(
          `${dep.path}: ${dep.name} is ${dep.range}, standalone templates carry the catalog range ${catalogRange}`,
        );
      }
    } else if (dep.range !== "catalog:") {
      failures.push(`${dep.path}: ${dep.name} is ${dep.range}, use "catalog:" (${catalogRange})`);
    }
  }
  return failures;
}

function manifestDeps(path: string, options: { readonly standalone: boolean }): ManifestDep[] {
  const { standalone } = options;
  const parsed = readPackageJsonFile(path);
  const deps: ManifestDep[] = [];
  for (const section of SECTIONS) {
    for (const [name, range] of Object.entries(parsed[section] ?? {})) {
      deps.push({ path: relative(ROOT, path), name, range, standalone });
    }
  }
  return deps;
}

const rootCatalogSchema = z.object({
  workspaces: z.object({ catalog: z.record(z.string(), z.string()) }),
});

if (import.meta.main) {
  const catalog = rootCatalogSchema.parse(
    JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")),
  ).workspaces.catalog;
  const deps: ManifestDep[] = [
    ...manifestDeps(join(ROOT, "package.json"), { standalone: false }),
    ...walkFiles(join(ROOT, "packages"), (name) => name === "package.json").flatMap((file) =>
      manifestDeps(file, { standalone: false }),
    ),
    ...walkFiles(
      join(ROOT, "docs", "examples", "user-panes"),
      (name) => name === "package.json",
    ).flatMap((file) => manifestDeps(file, { standalone: true })),
  ];
  const failures = parityFailures(catalog, deps);
  if (failures.length > 0) {
    console.error(
      `dependency ranges diverge from the workspace catalog:\n${failures.map((line) => `  ${line}`).join("\n")}`,
    );
    process.exit(1);
  }
}
