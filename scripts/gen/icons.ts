#!/usr/bin/env bun
/**
 * Icons are pure CSS: the UI renders `<Icon name="plus" />` and a theme maps
 * `data-icon="plus"` to a mask image. This script collects every icon name the
 * code uses and writes one `[data-icon="x"] { --icon: url(...) }` rule per name
 * between the `@generated icons:start/end` markers of each theme css under docs/gen/themes
 * and of the shared base's scripts/gen/themes/shared/icons.css (the themes are generated from it).
 * `--check` fails instead of writing when a block is missing a name or stale.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { getIconCSS, getIconData } from "@iconify/utils";
import { icons } from "@iconify-json/lucide";
import { iconNamesInSource } from "@pane-ade/loader";
import { walkFiles } from "../lib/fs.ts";

const ROOT = join(import.meta.dir, "../..");
const EXAMPLES = join(ROOT, "docs", "examples");
const THEME_SOURCES = join(ROOT, "scripts", "gen", "themes");
const SOURCE_ROOTS = [join(ROOT, "packages"), join(EXAMPLES, "user-panes")];
const START = "/* @generated icons:start */";
const END = "/* @generated icons:end */";
const CHECK = process.argv.includes("--check");

function walk(dir: string, accept: (name: string) => boolean): string[] {
  return walkFiles(dir, accept, { skip: [".git"] });
}

function usedNames(): string[] {
  const files = [
    ...SOURCE_ROOTS.flatMap((dir) => walk(dir, (name) => /\.(tsx?|json)$/.test(name))),
    join(EXAMPLES, "pane-ade.example.json"),
  ];
  const names = new Set<string>();
  for (const file of files) {
    for (const name of iconNamesInSource(readFileSync(file, "utf8"))) names.add(name);
  }
  return [...names].sort();
}

function rule(name: string): string {
  const data = getIconData(icons, name);
  if (!data) throw new Error(`icon "${name}" is not a lucide icon`);
  const css = getIconCSS(data, { mode: "mask", varName: "icon" });
  const url = /--icon:\s*(url\("[^"]*"\));/.exec(css)?.[1];
  if (!url) throw new Error(`no mask data for icon "${name}"`);
  return `[data-icon="${name}"] {\n  --icon: ${url};\n}`;
}

const names = usedNames();
const block = [START, ...names.map(rule), END].join("\n");
const pattern = new RegExp(`${escapeRegExp(START)}[\\s\\S]*?${escapeRegExp(END)}`);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

let failed = false;
const cssFiles = [...walk(THEME_SOURCES, (name) => name.endsWith(".css"))];
for (const file of cssFiles) {
  const css = readFileSync(file, "utf8");
  if (!pattern.test(css)) continue;
  const next = css.replace(pattern, () => block);
  const label = relative(ROOT, file);
  if (next === css) continue;
  if (CHECK) {
    const have = new Set(
      [...(pattern.exec(css)?.[0] ?? "").matchAll(/\[data-icon="([^"]+)"\]/g)].map((m) => m[1]),
    );
    const missing = names.filter((name) => !have.has(name));
    console.error(
      `${label}: icon block is ${missing.length > 0 ? `missing ${missing.join(", ")}` : "stale"}; run \`bun run fix\``,
    );
    failed = true;
  } else {
    writeFileSync(file, next);
    console.log(`${label}: ${names.length} icons`);
  }
}
if (failed) process.exit(1);
