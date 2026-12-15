import { describe, expect, test } from "bun:test";
import type { Pane } from "@pane-ade/ui";
import { TASK_META_KEY, type TaskSession } from "../shared/index.ts";
import { joinRuns, runPanesOf } from "./runs.ts";

type PaneFields = Pick<Pane, "id" | "sort" | "config" | "type">;

// The fields `joinRuns` and `runPanesOf` read; a pane of this workspace is the rest.
function pane(fields: PaneFields): Pane {
  return { surfaceId: "w1", createdAt: 0, updatedAt: 0, ...fields };
}

const taskPane = (id: string, sort: number, source: string, name: string) =>
  pane({ id, sort, type: "terminal", config: { meta: { [TASK_META_KEY]: { source, name } } } });

const plainPane = (id: string, sort: number) => pane({ id, sort, type: "editor", config: {} });

const session = (
  paneId: string,
  running: boolean,
  exitCode: number | null = null,
): TaskSession => ({
  paneId,
  running,
  exitCode,
  startedAt: 1,
});

describe("joinRuns", () => {
  test("a run's state comes from its terminal session, and a pane with none is idle", () => {
    const runs = joinRuns(
      [
        taskPane("a", 1, "bun", "dev"),
        taskPane("b", 2, "make", "build"),
        taskPane("c", 3, "cargo", "test"),
        plainPane("d", 4),
      ],
      [session("a", true), session("b", false, 0)],
    );
    expect(runs.map((run) => [run.paneId, run.state, run.exitCode])).toEqual([
      ["c", "idle", undefined],
      ["b", "exited", 0],
      ["a", "running", undefined],
    ]);
  });

  test("runs come newest first, by pane sort", () => {
    const runs = joinRuns([taskPane("old", 1, "bun", "a"), taskPane("new", 9, "bun", "b")], []);
    expect(runs.map((run) => run.paneId)).toEqual(["new", "old"]);
  });
});

describe("runPanesOf", () => {
  test("keeps only the task panes, newest first", () => {
    const panes = runPanesOf([
      plainPane("x", 1),
      taskPane("y", 5, "bun", "dev"),
      taskPane("z", 3, "make", "build"),
    ]);
    expect(panes.map((item) => item.id)).toEqual(["y", "z"]);
  });
});
