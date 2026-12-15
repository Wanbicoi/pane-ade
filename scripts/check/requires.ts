#!/usr/bin/env bun
// @unit check.requires Fail when a pane's client names another pane's command without declaring it
// A client that runs `runCommand("x")` where another pane owns command `x` depends
// on that pane, so its client manifest must list it in `requires`. Commands the
// shell owns are not panes and need no declaration. Views and pane types named
// through a published constant are checked by their import, not here.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const PANES = "packages/panes";

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) && !name.includes("css-hooks")
      ? [path]
      : [];
  });
}

function read(path: string): string {
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

const panes = readdirSync(PANES).filter((name) => statSync(join(PANES, name)).isDirectory());

const owners = new Map<string, string>();
const ids = new Map<string, string>();
for (const dir of panes) {
  const manifest = read(join(PANES, dir, "src/shared/manifest.ts"));
  const id = /\bid: "([\w-]+)",\s*\n\s*version:/.exec(manifest)?.[1];
  if (!id) continue;
  ids.set(dir, id);
  for (const match of manifest.matchAll(/\bid: "([\w.]+)",\s*\n\s*title:/g)) {
    const command = match[1];
    if (command) owners.set(command, id);
  }
}

const errors: string[] = [];
for (const dir of panes) {
  const self = ids.get(dir);
  const clientDir = join(PANES, dir, "src/client");
  if (!existsSync(clientDir)) continue;
  const files = sources(clientDir);
  const manifest = read(join(clientDir, "manifest.tsx"));
  const declared = new Set(
    [...(/requires:\s*\[([^\]]*)\]/.exec(manifest)?.[1] ?? "").matchAll(/"([\w-]+)"/g)].map(
      (match) => match[1],
    ),
  );
  for (const file of files) {
    for (const match of read(file).matchAll(/runCommand\(\s*"([\w.]+)"/g)) {
      const command = match[1];
      const owner = command ? owners.get(command) : undefined;
      if (owner && owner !== self && !declared.has(owner)) {
        errors.push(
          `${file}: runs "${command}" (${owner}) but ${self} does not require "${owner}"`,
        );
      }
    }
  }
}

if (errors.length > 0) {
  for (const error of errors) console.error(`[requires] ${error}`);
  process.exit(1);
}
console.log("[requires] ok");
