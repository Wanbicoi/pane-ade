import { describe, expect, test } from "bun:test";
import type { TaskRun } from "../shared/index.ts";
import { tasksViewState } from "./view-state.ts";

const RUN: TaskRun = {
  paneId: "p1",
  source: "bun",
  name: "test",
  state: "running",
  exitCode: undefined,
  startedAt: 1,
};

describe("tasksViewState", () => {
  test("waits for the first workspace load", () => {
    expect(tasksViewState({ workspaceId: undefined, runs: [], error: undefined })).toEqual({
      kind: "loading",
    });
  });

  test("an error wins over an empty list", () => {
    expect(tasksViewState({ workspaceId: "w1", runs: [], error: "unknown workspace" })).toEqual({
      kind: "error",
      message: "unknown workspace",
    });
  });

  test("a loaded workspace with no runs is empty", () => {
    expect(tasksViewState({ workspaceId: "w1", runs: [], error: undefined })).toEqual({
      kind: "empty",
    });
  });

  test("runs are the ready state", () => {
    expect(tasksViewState({ workspaceId: "w1", runs: [RUN], error: undefined })).toEqual({
      kind: "ready",
      runs: [RUN],
    });
  });
});
