import { errorMessage, PaneAdeError } from "@pane-ade/core";
import { createLogger } from "@pane-ade/core/logger";

const log = createLogger("trpc");

type Level = "warn" | "error";
type Sink = (level: Level, message: string, error: unknown) => void;

/** @public Test seam: the structural shape of a tRPC error. */
export interface TrpcFailure {
  readonly message: string;
  readonly code?: string;
  readonly cause?: unknown;
  readonly data?: { readonly httpStatus?: number };
}

interface TrpcFailureContext {
  readonly path?: string | null;
  readonly type?: string;
}

function findPaneAdeError(error: unknown, seen = new Set<unknown>()): PaneAdeError | null {
  if (error instanceof PaneAdeError) return error;
  if (typeof error !== "object" || error === null || seen.has(error)) return null;
  seen.add(error);
  if ("cause" in error) return findPaneAdeError(error.cause, seen);
  return null;
}

const defaultSink: Sink = (level, message, error) => {
  if (level === "error") log.error(message, error);
  else log.warn(message);
};

// @unit server.log-trpc-error Log one tRPC failure without its input
// An PaneAdeError is an expected caller failure and logs at warn; any
// other throw is an internal fault and logs at error with a stack. The sink is
// injectable so the behavior is testable without the server.
export function logTrpcError(
  error: TrpcFailure,
  context: TrpcFailureContext = {},
  sink: Sink = defaultSink,
): void {
  const expected = findPaneAdeError(error) !== null;
  const fields = [
    context.path ?? "unknown",
    context.type,
    error.code,
    error.data?.httpStatus === undefined ? undefined : String(error.data.httpStatus),
  ].filter((field): field is string => field !== undefined);
  const normalized =
    error instanceof Error ? error : new Error(error.message, { cause: error.cause });
  // NOTE: A tRPC error often repeats its cause's message; use the cause chain once
  // so a failure reads "boom" rather than "boom: boom".
  const detail =
    error.cause instanceof Error && error.cause.message === error.message
      ? errorMessage(error.cause)
      : errorMessage(normalized);
  const message = `${fields.join(" ")}: ${detail}`;
  sink(expected ? "warn" : "error", message, error);
}
