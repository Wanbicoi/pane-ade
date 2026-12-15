import { readdirSync } from "node:fs";
import { join } from "node:path";

const BUILD_DIRS = ["node_modules", "dist"] as const;

interface WalkOptions {
  readonly skip?: readonly string[];
  readonly regularFilesOnly?: boolean;
}

export function walkFiles(
  dir: string,
  accept: (name: string) => boolean,
  options: WalkOptions = {},
): string[] {
  const skip = new Set<string>([...BUILD_DIRS, ...(options.skip ?? [])]);
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(path, accept, options));
    else if ((!options.regularFilesOnly || entry.isFile()) && accept(entry.name)) files.push(path);
  }
  return files;
}
