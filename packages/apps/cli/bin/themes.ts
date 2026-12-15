import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { BUNDLED_THEMES } from "@pane-ade/composition/server";
import { PaneAdeError } from "@pane-ade/core";

// @unit cli.themes-export Copy the built-in themes into a folder as css files
// Writes `<dir>/<style>/<name>.css`, the path a `built-in:<style>/<name>` names. A file that
// already exists is kept, so a user's edits to a copy survive a re-export.
export function exportThemes(destination: string): { written: string[]; kept: string[] } {
  const root = resolve(destination);
  const written: string[] = [];
  const kept: string[] = [];
  for (const [name, css] of Object.entries(BUNDLED_THEMES)) {
    const target = join(root, `${name}.css`);
    if (existsSync(target)) {
      kept.push(target);
      continue;
    }
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, css);
    written.push(target);
  }
  if (written.length === 0 && kept.length === 0) {
    throw new PaneAdeError("this build carries no built-in themes");
  }
  return { written, kept };
}
