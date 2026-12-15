#!/usr/bin/env bun
import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { readPackageJson } from "../lib/package-json.ts";

const ROOT = join(import.meta.dir, "../..");
const PACKAGES = join(ROOT, "packages");
const LAYERS = new Set(["kernel", "panes", "apps"]);

interface PackageInfo {
  name: string;
  dir: string;
  exports: Record<string, string> | null;
}

function readPackage(dir: string): PackageInfo | null {
  try {
    const data = readPackageJson(dir);
    if (!data.name) return null;
    const exports =
      typeof data.exports === "string" ? { ".": data.exports } : (data.exports ?? null);
    return { name: data.name, dir, exports };
  } catch {
    return null;
  }
}

const packages: PackageInfo[] = [];
const errors: string[] = [];

for (const entry of readdirSync(PACKAGES, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const layerDir = join(PACKAGES, entry.name);
  if (entry.name === "sdk" || entry.name === "contracts") {
    const info = readPackage(layerDir);
    if (info) packages.push(info);
    continue;
  }
  if (!LAYERS.has(entry.name)) {
    errors.push(`unknown top-level package group: packages/${entry.name}`);
    continue;
  }
  for (const child of readdirSync(layerDir, { withFileTypes: true })) {
    if (!child.isDirectory()) continue;
    const info = readPackage(join(layerDir, child.name));
    if (info) packages.push(info);
  }
}

for (const info of packages) {
  const path = relative(ROOT, info.dir);
  for (const [key, target] of Object.entries(info.exports ?? {})) {
    if (!target.startsWith("./")) {
      errors.push(`${path}: export "${key}" points outside the package: ${target}`);
    }
  }
  switch (info.name) {
    case "@pane-ade/sdk": {
      const expected = [".", "./client", "./server"].sort();
      const actual = Object.keys(info.exports ?? {}).sort();
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        errors.push(
          `@pane-ade/sdk: exports must be ${expected.join(", ")}, got ${actual.join(", ")}`,
        );
      }
      break;
    }
    case "@pane-ade/contracts":
      if (!info.exports || !("./*" in info.exports)) {
        errors.push('@pane-ade/contracts: must export "./*"');
      }
      break;
    case "@pane-ade/panes-terminal":
    case "@pane-ade/panes-media":
    case "@pane-ade/panes-explorer": {
      for (const key of [".", "./client", "./server"]) {
        if (!info.exports || !(key in info.exports)) {
          errors.push(`${info.name}: missing export "${key}"`);
        }
      }
      break;
    }
    case "@pane-ade/panes-git":
    case "@pane-ade/panes-editor":
      for (const key of [".", "./client"]) {
        if (!info.exports || !(key in info.exports)) {
          errors.push(`${info.name}: missing export "${key}"`);
        }
      }
      break;
    default:
      if (info.exports && !("." in info.exports)) {
        errors.push(`${info.name}: missing "." export`);
      }
  }
}

if (errors.length > 0) {
  for (const error of errors) console.error(`[layers] ${error}`);
  process.exit(1);
}

console.log(`[layers] ${packages.length} packages, all in a known layer`);
