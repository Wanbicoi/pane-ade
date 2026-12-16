import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { PaneDescriptor } from "./discover.ts";

/** The schema file `reload` imports again, so an edit to it needs no restart. */
const METHODS_FILE = "methods.ts";

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (!entry.isDirectory()) return [path];
    return entry.name === "node_modules" ? [] : files(path);
  });
}

// @unit loader.kernel-inputs Fingerprint the files of a pane the kernel imports once, at start
// The shared entry, the files beside it in `src/shared/` (what it imports) and package.json are
// read when pane-ade starts, so an edit to them cannot be applied by a reload. Comparing this
// fingerprint with the one taken at load tells a reload when the edit needs a restart of pane-ade.
// A pane whose `shared` entry lives elsewhere is fingerprinted by that one file, so an edit to
// its client or server code never reads as a restart.
export function kernelInputs(descriptor: Pick<PaneDescriptor, "dir" | "shared">): string {
  const sharedDir = join(descriptor.dir, "src", "shared");
  const beside = files(sharedDir).filter((path) => path !== join(sharedDir, METHODS_FILE));
  const paths = new Set([join(descriptor.dir, "package.json"), descriptor.shared, ...beside]);
  return [...paths]
    .map((path) => {
      if (!existsSync(path)) return `${path}:missing`;
      const stat = statSync(path);
      return `${path}:${stat.mtimeMs}:${stat.size}`;
    })
    .join("\n");
}
