/*
 * NOTE: Git failures arrive as `unknown`, and the one thing the pane needs from
 * them is a Node error code (to tell "git is not installed" from a real
 * failure). It is narrowed here so callers never assert a shape they have not
 * checked.
 */

export function isErrnoError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}
