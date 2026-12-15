#!/usr/bin/env bun
/**
 * Keeps a pane's client code off the server's active workspace. Each device works in a
 * workspace of its own (`shellWorkspaceId`, which a phone picks for itself), so a pane that
 * reads `activeWorkspaceId` acts on the wrong workspace the moment the phone and the desktop
 * differ. A pane reads `shellWorkspaceId(clientState())` or `useShellWorkspaceId()` from
 * `@pane-ade/ui`. Tests and the css-hooks fixtures may seed `activeWorkspaceId`.
 *
 * Usage: `bun scripts/check/pane-workspace.ts`.
 */
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { walkFiles } from "../lib/fs.ts";

const ROOT = join(import.meta.dir, "../..");
const PANES = join(ROOT, "packages", "panes");

/** @public One read of the active workspace in a pane's client code. */
export interface ActiveWorkspaceRead {
  readonly line: number;
}

/** @public The lines of `text` that name `activeWorkspaceId` outside a comment. */
export function activeWorkspaceReads(text: string): ActiveWorkspaceRead[] {
  const found: ActiveWorkspaceRead[] = [];
  text.split("\n").forEach((content, index) => {
    const code = content.replace(/\/\/.*$/, "").replace(/\/\*.*?\*\//g, "");
    if (/\bactiveWorkspaceId\b/.test(code)) found.push({ line: index + 1 });
  });
  return found;
}

function isPaneClientSource(path: string): boolean {
  return (
    path.includes(`${join("src", "client")}`) &&
    /\.tsx?$/.test(path) &&
    !/\.test\.tsx?$/.test(path) &&
    !path.endsWith("css-hooks.tsx")
  );
}

if (import.meta.main) {
  const failures: string[] = [];
  for (const file of walkFiles(PANES, (name) => /\.tsx?$/.test(name))) {
    if (!isPaneClientSource(file)) continue;
    for (const read of activeWorkspaceReads(readFileSync(file, "utf8"))) {
      failures.push(`${relative(ROOT, file)}:${read.line}`);
    }
  }
  if (failures.length > 0) {
    console.error(
      `pane client code reads activeWorkspaceId; use shellWorkspaceId(clientState()) or useShellWorkspaceId():\n${failures.map((line) => `  ${line}`).join("\n")}`,
    );
    process.exit(1);
  }
}
