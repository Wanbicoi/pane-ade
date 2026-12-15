import { PaneAdeError } from "@pane-ade/core";
import { PANE_EXPECTED_FAILURE, RpcError } from "./rpc.ts";

// A pane method's PaneAdeError is written for the caller, so it must reach the host with its
// message: the host answers it as a 400 with that message, not as an internal server error.

/** The child side: a pane's expected failure as the RPC error that carries its message. */
export function expectedFailureOut(error: unknown): RpcError | undefined {
  return error instanceof PaneAdeError
    ? new RpcError(error.message, PANE_EXPECTED_FAILURE)
    : undefined;
}

/** The host side: an expected failure from a pane as a PaneAdeError; any other error unchanged. */
export function expectedFailureIn(error: unknown): unknown {
  return error instanceof RpcError && error.code === PANE_EXPECTED_FAILURE
    ? new PaneAdeError(error.message)
    : error;
}
