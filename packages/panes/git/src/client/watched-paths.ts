import { isAbsoluteWirePath, resolveWirePath } from "@pane-ade/sdk";

/** A path as the watcher wants it: absolute or `~`-relative; a relative one starts at `base`. */
function absoluteIn(base: string, path: string): string {
  if (isAbsoluteWirePath(path) || path.startsWith("~")) return path;
  return resolveWirePath(base, path);
}

// @unit git.watched-paths Name the files whose change makes a diff stale
// The file on show, and the file it is compared against, spelled absolutely
// because the watcher reports paths the way the pane named them. A diff against
// git has one file; HEAD moving is not a file change, so the reload button covers it.
// Null while there is no file or no folder to start a relative path from.
export function watchedPaths(
  base: string | null,
  path: string | null,
  against: string | null,
): string[] | null {
  if (path === null || base === null) return null;
  const files = [absoluteIn(base, path)];
  if (against !== null) files.push(absoluteIn(base, against));
  return files;
}
