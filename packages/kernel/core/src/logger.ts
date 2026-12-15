/** Every level, least severe first; the one list the config and the wire format take theirs from. */
export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

function severity(level: LogLevel): number {
  return LOG_LEVELS.indexOf(level);
}

type LogSink = Pick<typeof console, "log" | "warn" | "error">;

export interface LogEntry {
  time: string;
  level: LogLevel;
  /** The subsystem that logged: `server`, `trpc`, `loader`, or the id of a pane package. */
  ns: string;
  /** Short, dotted and stable for a `debug` line (`area.what-happened`), a sentence for a problem. */
  message: string;
  /** Flat ids and states; never message bodies or command text. */
  fields?: Record<string, unknown>;
}

type LogEntrySink = (entry: LogEntry) => void;

interface LoggerOptions {
  level?: LogLevel;
  sink?: LogSink;
}

interface Logger {
  /** A trailing plain object is the entry's fields; any other extra argument only reaches the console. */
  debug(message: string, ...args: unknown[]): void;
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}

interface LogLevels {
  level: LogLevel;
  namespaces: Record<string, LogLevel>;
}

function isLevel(value: string): value is LogLevel {
  return LOG_LEVELS.some((level) => level === value);
}

interface ParsedLogLevels {
  level?: LogLevel;
  namespaces: Record<string, LogLevel>;
}

// @unit core.parse-log-levels Read a level list such as `info,ns=debug`
// A bare level sets the default; `name=level` sets one namespace. Anything else is ignored.
/** @public Exported for its test. */
export function parseLogLevels(raw: string | undefined): ParsedLogLevels {
  const parsed: ParsedLogLevels = { namespaces: {} };
  for (const part of (raw ?? "").split(",")) {
    const [rawName, rawLevel] = part.split("=");
    const name = rawName?.trim();
    const level = rawLevel?.trim();
    if (name === undefined || name === "") continue;
    if (level === undefined) {
      if (isLevel(name)) parsed.level = name;
    } else if (isLevel(level)) {
      parsed.namespaces[name] = level;
    }
  }
  return parsed;
}

// NOTE: The levels and the sinks are process-wide on purpose: a logger is made at module load,
// long before the config is read, and every one of them must see the same levels and sinks.
const fromEnv = parseLogLevels(process.env.PANE_ADE_LOG);
let configured: LogLevels = { level: "info", namespaces: {} };

// @unit core.configure-logging Set the levels the config asks for, under PANE_ADE_LOG
// `PANE_ADE_LOG` is for one run, so what it names wins over the config.
export function configureLogging(next: Partial<LogLevels>): void {
  configured = {
    level: next.level ?? configured.level,
    namespaces: { ...(next.namespaces ?? configured.namespaces) },
  };
}

function levelFor(namespace: string): LogLevel {
  return (
    fromEnv.namespaces[namespace] ??
    fromEnv.level ??
    configured.namespaces[namespace] ??
    configured.level
  );
}

const entrySinks = new Set<LogEntrySink>();

export function addLogSink(sink: LogEntrySink): () => void {
  entrySinks.add(sink);
  return () => void entrySinks.delete(sink);
}

function isFields(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

// @unit core.create-logger Create a namespaced logger that drops messages below the level
export function createLogger(namespace: string, options: LoggerOptions = {}): Logger {
  const prefix = `[pane-ade:${namespace}]`;
  const sink = options.sink ?? console;
  const log = (level: LogLevel, message: string, args: unknown[]) => {
    if (severity(level) < severity(options.level ?? levelFor(namespace))) return;
    const time = new Date().toISOString();
    const last = args.at(-1);
    const fields = isFields(last) ? last : undefined;
    const fn = level === "error" ? sink.error : level === "warn" ? sink.warn : sink.log;
    fn(`${time} ${prefix} ${message}`, ...args);
    if (entrySinks.size === 0) return;
    const entry: LogEntry = { time, level, ns: namespace, message, ...(fields ? { fields } : {}) };
    for (const entrySink of entrySinks) entrySink(entry);
  };
  return {
    debug: (m, ...a) => log("debug", m, a),
    info: (m, ...a) => log("info", m, a),
    warn: (m, ...a) => log("warn", m, a),
    error: (m, ...a) => log("error", m, a),
  };
}
