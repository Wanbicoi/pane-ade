import { createLogger } from "@pane-ade/core/logger";

type PaneLogger = ReturnType<typeof createLogger>;

const LOADER_NS = "loader";

const loggers = new Map<string, PaneLogger>();

const paneNamespaces = new Set<string>();

export function isPaneNamespace(ns: string): boolean {
  return paneNamespaces.has(ns);
}

// @unit loader.pane-log Get the logger for a pane's lines, or the loader's own
// A line about a pane is logged under that pane's id, so the levels and the file treat the
// loader's report of a pane and the pane's own lines alike. No pane means the loader itself.
export function paneLog(pane: string | null): PaneLogger {
  const ns = pane ?? LOADER_NS;
  let logger = loggers.get(ns);
  if (!logger) {
    logger = createLogger(ns);
    loggers.set(ns, logger);
    if (pane !== null) paneNamespaces.add(ns);
  }
  return logger;
}
