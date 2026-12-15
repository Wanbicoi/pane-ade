import { addLogSink } from "@pane-ade/core/logger";
import { isPaneNamespace } from "./pane-log.ts";

/** NOTE: Most messages kept for one pane: a pane that fails in a loop must not grow this without end. */
const KEEP_PER_PANE = 20;

export interface PaneProblems {
  all(): ReadonlyMap<string, readonly string[]>;
  stop(): void;
}

// @unit loader.track-pane-problems Keep each pane's standing problems from the lines it logs
// A warning or an error stands until the pane logs an `info` line (it loaded, it reloaded),
// which says it is well again. A line only counts when its level is kept, so a level above
// `warn` hides warnings from here as well as from the file. Only the names the loader logs a
// pane or a pane's process under count: its own lines and the server's name no pane.
export function trackPaneProblems(): PaneProblems {
  const problems = new Map<string, string[]>();
  const stop = addLogSink(({ level, ns, message }) => {
    if (level === "debug" || !isPaneNamespace(ns)) return;
    if (level === "info") {
      problems.delete(ns);
      return;
    }
    problems.set(ns, [...(problems.get(ns) ?? []), message].slice(-KEEP_PER_PANE));
  });
  return { all: () => new Map(problems), stop };
}
