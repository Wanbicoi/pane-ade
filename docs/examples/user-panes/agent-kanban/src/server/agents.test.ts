import { expect, test } from "bun:test";
import type { AgentRecordView } from "@pane-ade/contracts/agents";
import { parseSnapshot, rowsOf, snapshotOf } from "./agents.ts";

function agent(overrides: Partial<AgentRecordView>): AgentRecordView {
  return {
    id: "p1:null",
    paneId: "p1",
    recordId: null,
    app: "claude",
    title: null,
    msg: null,
    kind: null,
    progress: null,
    state: "working",
    firstSeenAt: 1,
    lastSeenAt: 1,
    ...overrides,
  };
}

test("a record that repeats what its pane's own record shows is dropped", () => {
  const own = agent({ id: "p1:null" });
  const repeat = agent({ id: "p1:s1", recordId: "s1" });
  expect(rowsOf([repeat, own]).map((row) => row.id)).toEqual(["p1:null"]);
});

test("a subagent that shows something different stays a row", () => {
  const own = agent({ id: "p1:null" });
  const sub = agent({ id: "p1:s1", recordId: "s1", state: "blocked" });
  expect(rowsOf([own, sub]).map((row) => row.id)).toEqual(["p1:null", "p1:s1"]);
});

test("the same report in two panes is two rows", () => {
  const rows = rowsOf([agent({ id: "p1:null" }), agent({ id: "p2:null", paneId: "p2" })]);
  expect(rows).toHaveLength(2);
});

test("a snapshot survives a round trip", () => {
  const snapshot = snapshotOf(agent({ title: "Fix", kind: "question", progress: 30 }), {
    place: { type: "terminal", config: { cwd: "/tmp" } },
    workspaceId: "w1",
  });
  expect(parseSnapshot(JSON.stringify(snapshot))).toEqual(snapshot);
});

test("a snapshot with an unknown state is refused", () => {
  const stored = JSON.stringify({
    ...snapshotOf(agent({}), { place: null, workspaceId: null }),
    state: "napping",
  });
  expect(() => parseSnapshot(stored)).toThrow();
});

test("a snapshot that is not an object is refused", () => {
  expect(() => parseSnapshot("[]")).toThrow();
});
