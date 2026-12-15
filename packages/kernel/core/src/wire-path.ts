import { isAbsolute, join, normalize, relative } from "pathe";

/** A drive (`C:/`, `C:\`) or a UNC prefix (`//srv`, `\\srv`, `\\?\`): the paths Windows owns. */
const WINDOWS_PATH = /^(?:[A-Za-z]:(?:[\\/]|$)|[\\/]{2})/;

/** Whether a path is one Windows owns: a drive or a UNC prefix. The one test of which kind of machine a path is on. */
export function isWindowsPath(path: string): boolean {
  return WINDOWS_PATH.test(path);
}

/** pathe reads `\` as a separator on every platform; this stands for one that is part of a name. */
const NAME_BACKSLASH = "\uE000";

/** `\` separates only in a drive or UNC path; in any other path it is a character of a name. */
function hideNameBackslashes(path: string): string {
  return WINDOWS_PATH.test(path) ? path : path.replaceAll("\\", NAME_BACKSLASH);
}

function showNameBackslashes(path: string): string {
  return path.replaceAll(NAME_BACKSLASH, "\\");
}

/**
 * The one reading of a path that the browser and the server share (`node:path` cannot run in the
 * browser). A trailing slash goes, as `node:path` does it. `\` separates only after a drive or UNC
 * prefix, so a Linux file name that has one stays. An absolute `path` ignores `base`.
 */
export function resolveWirePath(base: string, path: string): string {
  const named = hideNameBackslashes(path);
  const wire = isAbsolute(named) ? normalize(named) : join(hideNameBackslashes(base), named);
  return showNameBackslashes(wire.replace(/([^/:])\/$/, "$1"));
}

/** Whether a path starts at a root: `/`, a drive (`C:/`, `C:\`) or a UNC prefix; a bare `\` does not. */
export function isAbsoluteWirePath(path: string): boolean {
  return isAbsolute(hideNameBackslashes(path));
}

/** Folds the case of a drive or UNC path, which NTFS compares without it; any other path is exact. */
function comparable(path: string): string {
  const wire = resolveWirePath("/", path);
  return WINDOWS_PATH.test(wire) ? wire.toLowerCase() : wire;
}

/**
 * `""` is the root itself. A drive or UNC path ignores case, as NTFS does; any other path keeps it.
 */
export function relativeInside(root: string, target: string): string | undefined {
  const from = relative(
    hideNameBackslashes(comparable(root)),
    hideNameBackslashes(comparable(target)),
  );
  if (from === ".." || from.startsWith("../") || isAbsolute(from)) return undefined;
  const wireRoot = resolveWirePath("/", root);
  return resolveWirePath("/", target).slice(wireRoot.length).replace(/^\//, "");
}
