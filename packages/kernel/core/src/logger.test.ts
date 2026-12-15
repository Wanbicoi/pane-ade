import { describe, expect, test } from "bun:test";
import {
  addLogSink,
  configureLogging,
  createLogger,
  type LogEntry,
  parseLogLevels,
} from "./logger.ts";

test("warn writes through the injected sink", () => {
  const calls: unknown[][] = [];
  const sink = {
    log: () => {},
    warn: (...args: unknown[]) => {
      calls.push(args);
    },
    error: () => {},
  };

  createLogger("test", { level: "debug", sink }).warn("hello");

  expect(calls).toHaveLength(1);
  expect(String(calls[0]?.[0])).toContain("[pane-ade:test] hello");
});

test("the level filters lower-severity lines", () => {
  const calls: unknown[][] = [];
  const sink = {
    log: (...args: unknown[]) => {
      calls.push(args);
    },
    warn: (...args: unknown[]) => {
      calls.push(args);
    },
    error: (...args: unknown[]) => {
      calls.push(args);
    },
  };

  const logger = createLogger("test", { level: "warn", sink });
  logger.info("hidden");
  logger.warn("shown");

  expect(calls).toHaveLength(1);
  expect(String(calls[0]?.[0])).toContain("shown");
});

const quiet = { log: () => {}, warn: () => {}, error: () => {} };

describe("entries", () => {
  test("a trailing plain object is the entry's fields, an error is not", () => {
    const entries: LogEntry[] = [];
    const off = addLogSink((entry) => entries.push(entry));
    try {
      const logger = createLogger("fields", { level: "debug", sink: quiet });
      logger.debug("agents.reset", { paneId: "p1", records: 2 });
      logger.error("failed", new Error("boom"));
      logger.info("plain");
    } finally {
      off();
    }
    expect(entries.map((entry) => entry.fields)).toEqual([
      { paneId: "p1", records: 2 },
      undefined,
      undefined,
    ]);
    expect(entries[0]).toMatchObject({ level: "debug", ns: "fields", message: "agents.reset" });
  });

  test("a removed sink hears nothing more", () => {
    const entries: LogEntry[] = [];
    const off = addLogSink((entry) => entries.push(entry));
    off();
    createLogger("gone", { level: "debug", sink: quiet }).info("x");
    expect(entries).toEqual([]);
  });

  test("a level filters entries before the sinks", () => {
    const entries: LogEntry[] = [];
    const off = addLogSink((entry) => entries.push(entry));
    try {
      const logger = createLogger("filtered", { level: "warn", sink: quiet });
      logger.debug("hidden");
      logger.warn("shown");
    } finally {
      off();
    }
    expect(entries.map((entry) => entry.message)).toEqual(["shown"]);
  });
});

describe("levels", () => {
  test("parseLogLevels reads a default and per-namespace levels", () => {
    expect(parseLogLevels("warn,agents=debug, acp = info")).toEqual({
      level: "warn",
      namespaces: { agents: "debug", acp: "info" },
    });
  });

  test("parseLogLevels ignores what it does not know", () => {
    expect(parseLogLevels("loud,agents=loud,=debug")).toEqual({ namespaces: {} });
    expect(parseLogLevels(undefined)).toEqual({ namespaces: {} });
  });

  test("a configured namespace level applies to loggers made before it", () => {
    const entries: LogEntry[] = [];
    const off = addLogSink((entry) => entries.push(entry));
    const logger = createLogger("late-config", { sink: quiet });
    try {
      logger.debug("before");
      configureLogging({ namespaces: { "late-config": "debug" } });
      logger.debug("after");
    } finally {
      off();
      configureLogging({ level: "info", namespaces: {} });
    }
    expect(entries.map((entry) => entry.message)).toEqual(["after"]);
  });
});
