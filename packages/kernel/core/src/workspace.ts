// A drive path takes either separator; importing the wire-path reader here would pull pathe's
// `process.cwd` into the browser bundle of the core root.
const DRIVE = /^[A-Za-z]:/;

// @unit core.folder-name Name a workspace after its folder: the last path segment, or the whole path for a root
// The one place that decides a workspace's default name, so the server and the
// rename prompt cannot disagree about what a null name restores.
export function folderName(path: string): string {
  const last = path
    .split(DRIVE.test(path) ? /[\\/]/ : "/")
    .filter((segment) => segment !== "")
    .pop();
  return last !== undefined ? last : path;
}

/**
 * The icon a workspace shows until its user picks another. It must be one the themes
 * define (see `WORKSPACE_ICONS`), so the default has a glyph in every theme.
 */
export const DEFAULT_WORKSPACE_ICON = "folder-open";

/**
 * The icons a user can give a workspace: every name here has a glyph in each example
 * theme. `Icon` paints a plain square for any other name, so the picker offers only these.
 */
export const WORKSPACE_ICONS: readonly string[] = [
  DEFAULT_WORKSPACE_ICON,
  "folder-tree",
  "git-branch",
  "globe",
  "bot",
  "brain",
  "monitor",
  "message-square",
  "file-code",
  "kanban",
  "layout-dashboard",
  "sparkles",
  "square-terminal",
  "stethoscope",
  "puzzle",
  "book-open-text",
  "plug",
  "users",
];
