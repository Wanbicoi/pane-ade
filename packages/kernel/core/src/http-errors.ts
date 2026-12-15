import { errorMessage, PaneAdeError } from "./errors.ts";

/** An HTTP status and a body that is safe to send to a client. */
interface HttpErrorReply {
  status: number;
  body: { error: string };
}

/** Where an expected and an unexpected failure go; the caller owns the sinks. */
interface HttpErrorLog {
  warn(message: string, error: unknown): void;
  error(message: string, error: unknown): void;
}

// @unit core.http-error-reply Map a thrown value to a client-safe HTTP reply
// An PaneAdeError is an expected failure and its message is written for
// the user, so it goes out with a 4xx and logs at warn. Anything else is a
// bug: the client gets a generic message and the cause goes to the log at
// error, because an internal message may name paths, SQL, or other internals.
export function httpErrorReply(error: unknown, log: HttpErrorLog): HttpErrorReply {
  if (error instanceof PaneAdeError) {
    log.warn(`expected failure serving a request: ${error.message}`, error);
    return { status: 400, body: { error: error.message } };
  }
  log.error(`unexpected error serving a request: ${errorMessage(error)}`, error);
  return { status: 500, body: { error: "internal server error" } };
}
