import { afterEach, expect, test } from "bun:test";
import { createLogger } from "@pane-ade/core/logger";
import { paneLog } from "./pane-log.ts";
import { trackPaneProblems } from "./pane-problems.ts";

const stops: (() => void)[] = [];

function track() {
  const problems = trackPaneProblems();
  stops.push(problems.stop);
  return problems;
}

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

test("a warning and an error stand, oldest first, until the pane logs an info line", () => {
  const problems = track();
  const log = paneLog("problems-standing");
  log.warn("slow");
  log.error("broke");
  expect(problems.all().get("problems-standing")).toEqual(["slow", "broke"]);
  log.info("reloaded");
  expect(problems.all().has("problems-standing")).toBe(false);
});

test("one pane's recovery does not clear another's problems", () => {
  const problems = track();
  paneLog("problems-a").error("a broke");
  paneLog("problems-b").error("b broke");
  paneLog("problems-a").info("loaded");
  expect([...problems.all().keys()]).toEqual(["problems-b"]);
});

test("a debug line is not a problem", () => {
  const problems = track();
  paneLog("problems-debug").debug("area.trace");
  expect(problems.all().has("problems-debug")).toBe(false);
});

test("the loader's own lines and the server's name no pane", () => {
  const problems = track();
  paneLog(null).error("loader trouble");
  createLogger("problems-server").error("not a pane");
  expect([...problems.all().keys()].filter((key) => key.startsWith("problems-server"))).toEqual([]);
  expect(problems.all().has("loader")).toBe(false);
});

test("a pane that fails in a loop keeps only its latest messages", () => {
  const problems = track();
  const log = paneLog("problems-loop");
  for (let index = 0; index < 50; index++) log.error(`failure ${index}`);
  const kept = problems.all().get("problems-loop") ?? [];
  expect(kept).toHaveLength(20);
  expect(kept.at(-1)).toBe("failure 49");
});

test("what all() returns does not change under the caller", () => {
  const problems = track();
  paneLog("problems-snapshot").error("first");
  const before = problems.all();
  paneLog("problems-snapshot").error("second");
  expect(before.get("problems-snapshot")).toEqual(["first"]);
});

test("a stopped tracker hears nothing more", () => {
  const problems = trackPaneProblems();
  problems.stop();
  paneLog("problems-stopped").error("late");
  expect(problems.all().has("problems-stopped")).toBe(false);
});
