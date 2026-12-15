/** The `code` a Node filesystem error carries, or undefined for anything else. */
export function fsErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  return typeof error.code === "string" ? error.code : undefined;
}

/** Whether a failure means "there is nothing at that path", as opposed to the host failing. */
export function isAbsentError(error: unknown): boolean {
  const code = fsErrorCode(error);
  return code === "ENOENT" || code === "ENOTDIR" || code === "ELOOP";
}

// @unit core.permission-error Test whether a filesystem error is a permission failure
// A route that cannot read a path because of permissions must say so;
// reporting it as "not found" hides a real, fixable problem from the user.
export function isPermissionError(error: unknown): boolean {
  const code = fsErrorCode(error);
  return code === "EACCES" || code === "EPERM";
}
