import type { OpenRequest, OpenResult, PickRequest, SearchResult } from "@pane-ade/sdk/client";
import { reportError } from "./notifications.ts";
import { open } from "./open.ts";
import { recordCommand } from "./recent-commands.ts";
import { focusPane } from "./reveal.ts";
import { getRuntime } from "./runtime.ts";
import type { Pane } from "./types.ts";

interface Workbench {
  open(request: OpenRequest): Promise<OpenResult>;
  focusPane(paneId: string): void;
  runCommand(id: string, args?: Record<string, unknown>): void;
  /**
   * Ask the user to choose one result of a kind, such as `file`. Resolves to the row
   * chosen (read its `value`), or null when they gave up or nothing can offer a choice.
   */
  pick(request: PickRequest): Promise<SearchResult | null>;
  /**
   * Ask the user for several choices in a row, such as a host and then a folder on it.
   * The picker stays open from the first `pick` until `run` settles, so a later pick can
   * depend on an earlier answer. A `pick` answers null when the user gave up, and every
   * pick after that answers null too. Resolves to what `run` returns, or null when it
   * threw (reported) or nothing can offer a choice.
   */
  pickSession<T>(run: (pick: SessionPick) => Promise<T>): Promise<T | null>;
}

type SessionPick = (request: PickRequest) => Promise<SearchResult | null>;

// @unit ui.run-command Run a client command
// Dispatches every bindable command id to the handler contributed by
// the kernel or a pane.
export function runCommand(id: string, args?: Record<string, unknown>): void {
  const handler = getRuntime().commands[id];
  if (!handler) {
    reportError(`unknown command: ${id}`, {
      severity: "warning",
      source: "command",
    });
    return;
  }
  // @call ui.record-command Remember the command as recent
  recordCommand(id);
  try {
    handler(args);
  } catch (error) {
    reportError(error, { source: `command.${id}` });
  }
}

export function paneTitle(pane: Pane): string {
  return getRuntime().paneTitle(pane);
}

// @unit ui.pick-session Ask the user for a run of choices, in one picker that stays open
// null (not undefined) is the answer of a user who gave up: it travels through a
// promise and an abandoned pick is a result, like `open`'s `{ ok: false }`.
// The caller names a kind, never the pane that provides it or the one that
// shows the choice. With no picker or no provider of the kind, the user is told and
// the caller gets null, as `open` does when no opener claims a target. The picker
// closes when `run` settles, however it settles, so a chain that stops early or
// throws leaves nothing open.
async function pickSession<T>(run: (pick: SessionPick) => Promise<T>): Promise<T | null> {
  const runtime = getRuntime();
  const source = "workbench.pick";
  if (!runtime.picker) {
    reportError("no pane registered a picker", { severity: "warning", source });
    return null;
  }
  const session = runtime.picker();
  const pickOne: SessionPick = async (request) => {
    if (!runtime.searchProviders.some((provider) => provider.kind === request.kind)) {
      reportError(`no pane provides ${request.kind} results to choose from`, {
        severity: "warning",
        source,
      });
      return null;
    }
    try {
      return await session.pick(request);
    } catch (error) {
      reportError(error, { source });
      return null;
    }
  };
  try {
    return await run(pickOne);
  } catch (error) {
    reportError(error, { source });
    return null;
  } finally {
    session.end();
  }
}

// @unit ui.pick Ask the user to choose a result of one kind
// One choice is a session of one, so there is a single way a picker is shown and closed.
function pick(request: PickRequest): Promise<SearchResult | null> {
  // @call ui.pick-session Ask in a session of one
  return pickSession((pickOne) => pickOne(request));
}

export const workbench: Workbench = { open, focusPane, runCommand, pick, pickSession };
