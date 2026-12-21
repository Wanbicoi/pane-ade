import type { FileTarget } from "../file-target.ts";

export interface FileLink extends FileTarget {
  anchor?: string;
}

const LINE_SUFFIX = /^(.*?)(?::(\d+))(?::(\d+))?$/;
export const DRIVE = /^[a-z]:(?:[\\/]|$)/i;
const DRIVE_ROOT = /^[a-z]:\/?$/i;

// @unit ui.parse-file-link Parse the text a link pattern matched into a file and position
// Splits the fragment before decoding so an encoded `#` stays in the
// filename, then reads an optional `:line` or `:line:col` suffix. A drive path
// (`C:\a.ts` or `C:/a.ts`) becomes a forward-slash path, the wire form; a
// backslash elsewhere is a relative Windows path, which stays unlinked.
export function parseFileLink(raw: string): FileLink | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("#")) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return null;
  if (/^(?:mailto|tel|data|javascript):/i.test(trimmed)) return null;
  if (trimmed.startsWith("//")) return null;
  const drive = DRIVE.test(trimmed);
  if (!drive && trimmed.includes("\\")) return null;

  const hashAt = trimmed.indexOf("#");
  const beforeFragment = hashAt >= 0 ? trimmed.slice(0, hashAt) : trimmed;
  const rawAnchor = hashAt >= 0 ? trimmed.slice(hashAt + 1) : undefined;
  const queryAt = beforeFragment.indexOf("?");
  const rawPath = queryAt >= 0 ? beforeFragment.slice(0, queryAt) : beforeFragment;
  if (!rawPath) return null;

  const path = decode(drive ? rawPath.replaceAll("\\", "/") : rawPath);
  if (!path || DRIVE_ROOT.test(path)) return null;
  const anchor = rawAnchor === undefined ? undefined : decode(rawAnchor);

  const match = LINE_SUFFIX.exec(path);
  if (!match) {
    return { path, ...(anchor !== undefined ? { anchor } : {}) };
  }
  const [, base, rawLine, rawCol] = match;
  if (!base) return null;
  const line = Number(rawLine);
  const col = rawCol === undefined ? undefined : Number(rawCol);
  if (!Number.isFinite(line) || line < 1) return null;
  if (col !== undefined && (!Number.isFinite(col) || col < 1)) return null;
  return {
    path: base,
    ...(line !== undefined ? { line } : {}),
    ...(col !== undefined ? { col } : {}),
    ...(anchor !== undefined ? { anchor } : {}),
  };
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
