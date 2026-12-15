import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogger, type LogEntry } from "@pane-ade/core/logger";
import { attachLogFile, diagnosticsLogPath, openLogFile } from "./log-file.ts";

const dirs: string[] = [];

function tempPath(name = "app.log"): string {
  const dir = mkdtempSync(join(tmpdir(), "pane-ade-log-"));
  dirs.push(dir);
  return join(dir, name);
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const entry = (message: string, fields?: Record<string, unknown>): LogEntry => ({
  time: "2026-11-24T05:00:00.000Z",
  level: "debug",
  ns: "agents",
  message,
  ...(fields ? { fields } : {}),
});

function lines(path: string): Record<string, unknown>[] {
  return readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}

test("a line is the four keys with the fields beside them", () => {
  const path = tempPath();
  openLogFile(path).write(entry("agents.reset", { paneId: "p1", records: 2 }));
  expect(lines(path)).toEqual([
    {
      paneId: "p1",
      records: 2,
      time: "2026-11-24T05:00:00.000Z",
      level: "debug",
      ns: "agents",
      message: "agents.reset",
    },
  ]);
});

test("a field cannot replace one of the four keys", () => {
  const path = tempPath();
  openLogFile(path).write(entry("real", { message: "fake", ns: "other", level: "error" }));
  expect(lines(path)[0]).toMatchObject({ message: "real", ns: "agents", level: "debug" });
});

test("one path has one writer", () => {
  const path = tempPath();
  expect(openLogFile(path)).toBe(openLogFile(path));
});

test("a file past its size moves to .1 and a new one starts", () => {
  const path = tempPath();
  const file = openLogFile(path, 300);
  for (let index = 0; index < 8; index++) file.write(entry(`line ${index}`, { index }));
  expect(existsSync(`${path}.1`)).toBe(true);
  const kept = [...lines(`${path}.1`), ...lines(path)].map((line) => line.index);
  expect(kept.at(-1)).toBe(7);
  expect(readFileSync(path, "utf8").length).toBeLessThanOrEqual(300);
});

test("the size is counted in bytes, not characters", () => {
  const path = tempPath();
  const file = openLogFile(path, 300);
  for (let index = 0; index < 4; index++) file.write(entry("é".repeat(40), { index }));
  expect(existsSync(`${path}.1`)).toBe(true);
  expect(statSync(path).size).toBeLessThanOrEqual(300);
});

test("a file deleted under the writer starts again instead of stopping the log", () => {
  const path = tempPath();
  const file = openLogFile(path, 300);
  file.write(entry("x".repeat(200)));
  rmSync(path);
  file.write(entry("y".repeat(200)));
  file.write(entry("after"));
  expect(readFileSync(path, "utf8")).toContain("after");
});

test("two spellings of one path share a writer", () => {
  const path = tempPath();
  expect(openLogFile(path)).toBe(openLogFile(join(path, "..", "app.log")));
});

test("attached, every logged line reaches the file until it is stopped", () => {
  const path = tempPath();
  const stop = attachLogFile(path);
  createLogger("attached-ns", { sink: { log() {}, warn() {}, error() {} } }).info("kept", {
    paneId: "p1",
  });
  stop();
  createLogger("attached-ns", { sink: { log() {}, warn() {}, error() {} } }).info("after stop");
  expect(lines(path)).toMatchObject([{ ns: "attached-ns", message: "kept", paneId: "p1" }]);
});

test("the log of a config folder is diagnostics.log in it", () => {
  expect(diagnosticsLogPath("/cfg")).toBe("/cfg/diagnostics.log");
});

test("a path that cannot be written does not throw", () => {
  expect(() => openLogFile("/proc/pane-ade-no/app.log").write(entry("x"))).not.toThrow();
});
