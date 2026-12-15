export class PaneAdeError extends Error {
  constructor(
    message: string,
    readonly code = "PANE_ADE_ERROR",
  ) {
    super(message);
    this.name = "PaneAdeError";
  }
}

// @unit core.error-message Read a caught value as a message, including its cause chain
// `unknown` is what a catch clause actually gives you. Nested causes
// are joined with ": " so the message keeps the context GN-32 asks for; a
// cause cycle stops at the repeated error instead of hanging.
export function errorMessage(error: unknown): string {
  return describeError(error, new Set());
}

function describeError(error: unknown, seen: Set<unknown>): string {
  if (!(error instanceof Error)) return typeof error === "string" ? error : String(error);
  if (seen.has(error)) return "";
  seen.add(error);
  const cause = error.cause;
  if (cause === undefined) return error.message;
  const detail = describeError(cause, seen);
  return detail === "" ? error.message : `${error.message}: ${detail}`;
}
