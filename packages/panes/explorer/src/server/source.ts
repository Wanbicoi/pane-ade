import { type HostFs, PaneAdeError } from "@pane-ade/sdk";
import { join } from "pathe";
import {
  EXPLORER_MAX_ENTRIES,
  type ExplorerEntry,
  type ExplorerEntryKind,
  type ExplorerListing,
  isDirectoryKind,
} from "../shared/index.ts";
import { buildIgnoreMatcher } from "./ignore.ts";

interface ListDirectoryOptions {
  showHidden: boolean;
  ignore: readonly string[];
  hidden: readonly string[];
}

function joinRelative(relativeDir: string, name: string): string {
  return relativeDir === "" ? name : `${relativeDir}/${name}`;
}

interface EntryKind {
  kind: ExplorerEntryKind;
  target?: string | null;
}

// NOTE: A directory entry is classified from its dirent, then a symlink is followed
// once for its kind and canonical target. A link whose target cannot be read is
// reported as broken instead of masquerading as a file that fails on open.
async function describeEntry(
  fs: HostFs,
  dir: string,
  name: string,
  isLink: boolean,
  isDir: boolean,
): Promise<EntryKind> {
  if (!isLink) return { kind: isDir ? "dir" : "file" };
  const path = join(dir, name);
  try {
    const target = await fs.realpath(path);
    const info = await fs.stat(target);
    return { kind: info.isDirectory ? "symlink-dir" : "symlink-file", target };
  } catch {
    return { kind: "symlink-broken", target: null };
  }
}

function compareEntries(a: ExplorerEntry, b: ExplorerEntry): number {
  const aDir = isDirectoryKind(a.kind) ? 0 : 1;
  const bDir = isDirectoryKind(b.kind) ? 0 : 1;
  if (aDir !== bDir) return aDir - bDir;
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}

// @unit explorer.list-directory List one workspace directory
// The kernel guard has already resolved the workspace root and the
// requested directory and refused any escape, so this only lists: it stats
// the directory, drops entries the ignore matcher hides (the hidden patterns
// while hidden entries are hidden, and the config ignore patterns always),
// then sorts and caps the result.
export async function listDirectory(
  fs: HostFs,
  dir: string,
  relativePath: string,
  options: ListDirectoryOptions,
): Promise<ExplorerListing> {
  let info: Awaited<ReturnType<HostFs["stat"]>>;
  try {
    info = await fs.stat(dir);
  } catch {
    throw new PaneAdeError("directory is missing");
  }
  if (!info.isDirectory) throw new PaneAdeError("path is not a directory");

  // @call explorer.build-ignore-matcher Skip ignored entries
  const matcher = buildIgnoreMatcher(options);
  const dirents = await fs.readdir(dir);
  const entries: ExplorerEntry[] = [];
  for (const dirent of dirents) {
    const name = dirent.name;
    const described = await describeEntry(fs, dir, name, dirent.isSymlink, dirent.isDirectory);
    const relative = joinRelative(relativePath, name);
    if (matcher.ignores(relative)) continue;
    entries.push({
      name,
      path: join(dir, name),
      relative,
      kind: described.kind,
      ...(described.target !== undefined ? { target: described.target } : {}),
    });
  }
  entries.sort(compareEntries);
  const truncated = entries.length > EXPLORER_MAX_ENTRIES;
  return {
    dir,
    relative: relativePath,
    entries: truncated ? entries.slice(0, EXPLORER_MAX_ENTRIES) : entries,
    truncated,
  };
}
