import { isAbsoluteWirePath, relativeInside, resolveWirePath } from "@pane-ade/core";

export interface FileTarget {
  path: string;
  line?: number;
  col?: number;
}

export interface WorkspaceRoot {
  id: string;
  path: string;
}

type FileTargetFailure = "no-workspace" | "directory";

type FileTargetResolution =
  | {
      ok: true;
      absolutePath: string;
      workspaceId?: string;
      line?: number;
      col?: number;
    }
  | { ok: false; reason: FileTargetFailure; message: string };

interface FileTargetContext {
  sourcePath: string | null;
  /** Workspace to resolve from when there is no source file; defaults to the active one. */
  workspaceId?: string | null;
  roots: readonly WorkspaceRoot[];
  activeWorkspaceId: string | null;
}

// @unit ui.resolve-file-target Resolve a file target to an absolute path
// A relative path resolves from the source file's directory, else from the
// workspace root. An absolute path is taken as is: a workspace is where a
// relative path starts, not a boundary, so a file anywhere may open. A `~/`
// path stays as typed: the browser does not know the home directory, so the
// server expands it when it reads the file.
export function resolveFileTarget(
  target: FileTarget,
  context: FileTargetContext,
): FileTargetResolution {
  const roots = context.roots.map((root) => ({
    id: root.id,
    path: normalizeAbsolutePath(root.path),
  }));
  const source =
    context.sourcePath && isAbsoluteWirePath(context.sourcePath)
      ? normalizeAbsolutePath(context.sourcePath)
      : null;
  const active = roots.find((root) => root.id === context.activeWorkspaceId) ?? roots[0];
  const requested = roots.find((root) => root.id === context.workspaceId);
  const home = (source ? deepestRoot(roots, source) : null) ?? requested ?? active;
  const base = source ? resolveWirePath(source, "..") : home?.path;
  if (target.path === "~" || target.path.startsWith("~/")) {
    if (target.path.endsWith("/")) {
      return { ok: false, reason: "directory", message: "cannot open a directory" };
    }
    return {
      ok: true,
      absolutePath: target.path,
      ...(target.line !== undefined ? { line: target.line } : {}),
      ...(target.col !== undefined ? { col: target.col } : {}),
    };
  }
  if (base === undefined && !isAbsoluteWirePath(target.path)) {
    return { ok: false, reason: "no-workspace", message: "no workspace is open" };
  }
  const absolutePath = resolveWirePath(base ?? "/", target.path);
  if (target.path.endsWith("/")) {
    return { ok: false, reason: "directory", message: "cannot open a directory" };
  }
  const containing = deepestRoot(roots, absolutePath);
  return {
    ok: true,
    absolutePath,
    ...(containing ? { workspaceId: containing.id } : {}),
    ...(target.line !== undefined ? { line: target.line } : {}),
    ...(target.col !== undefined ? { col: target.col } : {}),
  };
}

// @unit ui.normalize-absolute-path Normalize an absolute path without touching the filesystem
// Collapses `.`, `..`, and repeated separators, and keeps a drive (`C:/Users`). A `..` that
// climbs past the root is clamped, so containment rejects the result later.
/** @public */
export function normalizeAbsolutePath(path: string): string {
  return resolveWirePath("/", path);
}

function deepestRoot(roots: readonly WorkspaceRoot[], source: string): WorkspaceRoot | null {
  return (
    roots
      .filter((root) => relativeInside(root.path, source) !== undefined)
      .sort((a, b) => b.path.length - a.path.length)[0] ?? null
  );
}
