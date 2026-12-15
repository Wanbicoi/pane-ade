import { beforeEach, describe, expect, test } from "bun:test";
import type { AgentRecordView } from "../shared/index.ts";
import { agentsView, paneStatus, useAgents } from "./state.ts";

const AGENT: AgentRecordView = {
  id: "a1",
  paneId: "p1",
  recordId: null,
  app: "claude",
  title: null,
  msg: null,
  kind: null,
  progress: null,
  state: "working",
  firstSeenAt: 0,
  lastSeenAt: 0,
};

const WORKSPACES = [
  { id: "w1", name: "api" },
  { id: "w2", name: "web" },
];
const PANES = [
  { id: "p1", surfaceId: "w1" },
  { id: "p2", surfaceId: "w2" },
  { id: "p3", surfaceId: "w2" },
];

/** The pane's view of `agents`, in the api workspace, with nothing docked. */
function view(agents: AgentRecordView[], patch: Partial<Parameters<typeof agentsView>[0]> = {}) {
  return agentsView({
    agents,
    panes: PANES,
    dockPaneIds: new Set(),
    workspaces: WORKSPACES,
    firstWorkspaceId: "w1",
    thisWorkspaceOnly: false,
    ...patch,
  });
}

describe("foldRepeats", () => {
  const root = { ...AGENT, id: "p1:", app: "opencode", title: "t", state: "blocked" as const };
  const session = { ...root, id: "p1:ses_1", recordId: "ses_1" };

  test("a session record that repeats the pane's own record is folded away", () => {
    expect(view([session, root]).rows).toEqual([root]);
  });

  test("a record of another session stays", () => {
    const sub = { ...session, title: "reading", recordId: "task-1", id: "p1:task-1" };
    expect(view([root, sub]).rows).toEqual([root, sub]);
  });

  test("a record in another state than the pane's own stays", () => {
    const sub = { ...session, state: "working" as const };
    expect(view([root, sub]).rows).toEqual([root, sub]);
  });

  test("the same session with other progress folds into one row", () => {
    const own = { ...root, state: "working" as const, progress: null };
    const withId = { ...own, id: "p1:ses_1", recordId: "ses_1", progress: 40 };
    expect(view([own, withId]).rows).toHaveLength(1);
  });

  test("an identical record in another pane stays", () => {
    const other = { ...root, id: "p2:", paneId: "p2" };
    expect(view([root, other]).rows).toEqual([root, other]);
  });
});

describe("sortByUrgency", () => {
  test("a blocked agent comes before a working one", () => {
    const working = { ...AGENT, id: "w" };
    const blocked = { ...AGENT, id: "b", state: "blocked" as const };
    expect(view([working, blocked]).rows.map((a) => a.id)).toEqual(["b", "w"]);
  });

  test("agents in one state keep their order when the later one reports", () => {
    const first = { ...AGENT, id: "a", lastSeenAt: 1 };
    const reported = { ...AGENT, id: "b", lastSeenAt: 99, msg: "a second task" };
    expect(view([first, reported]).rows.map((a) => a.id)).toEqual(["a", "b"]);
  });
});

describe("lead rows", () => {
  test("only the first row of each pane leads", () => {
    const rows = [
      { ...AGENT, id: "p1:a" },
      { ...AGENT, id: "p1:b" },
      { ...AGENT, id: "p2:a", paneId: "p2" },
    ];
    expect([...view(rows).leadIds]).toEqual(["p1:a", "p2:a"]);
  });

  test("a pane's own record leads even when a sub-record sorts above it", () => {
    const rows = [
      { ...AGENT, id: "p1:sub", recordId: "sub" },
      { ...AGENT, id: "p1:" },
    ];
    expect([...view(rows).leadIds]).toEqual(["p1:"]);
  });
});

describe("paneStatus", () => {
  const own = { ...AGENT, id: "p1:", state: "done" as const };
  const sub = (state: AgentRecordView["state"]) => ({
    ...AGENT,
    id: "p1:task-1",
    recordId: "task-1",
    state,
  });

  test("a finished pane with a working subagent is partial", () => {
    expect(paneStatus([own, sub("working")], "p1")).toBe("partial");
  });

  test("a blocked subagent makes the pane blocked, whatever its own record says", () => {
    expect(paneStatus([own, sub("blocked")], "p1")).toBe("blocked");
  });

  test("a pane whose subagents are all finished shows its own state", () => {
    expect(paneStatus([own, sub("done")], "p1")).toBe("done");
  });

  test("a working pane with a working subagent stays working", () => {
    expect(paneStatus([{ ...own, state: "working" }, sub("working")], "p1")).toBe("working");
  });

  test("a pane without its own record has no state", () => {
    expect(paneStatus([sub("working")], "p1")).toBeUndefined();
  });

  test("the view names the pane's state for its lead row", () => {
    expect(view([own, sub("working")]).paneStates.get("p1")).toBe("partial");
  });
});

describe("useAgents", () => {
  beforeEach(() => useAgents.setState({ agents: [], error: null }));

  test("a failed list fetch records its message", () => {
    useAgents.getState().setError("agents.list failed");
    expect(useAgents.getState().error).toBe("agents.list failed");
  });

  test("a successful list fetch replaces the agents and clears the error", () => {
    useAgents.getState().setError("agents.list failed");
    useAgents.getState().set([AGENT]);
    expect(useAgents.getState().agents).toEqual([AGENT]);
    expect(useAgents.getState().error).toBeNull();
  });
});

describe("this workspace filter", () => {
  test("keeps the agents of the shell's workspace and of the dock", () => {
    const here = { ...AGENT, id: "h", paneId: "p1" };
    const there = { ...AGENT, id: "t", paneId: "p2" };
    const docked = { ...AGENT, id: "d", paneId: "p9" };
    const rows = view([here, there, docked], {
      thisWorkspaceOnly: true,
      dockPaneIds: new Set(["p9"]),
    }).rows;
    expect(rows.map((a) => a.id)).toEqual(["h", "d"]);
  });
});

describe("workspace sections", () => {
  test("one section per workspace, the shell's workspace first", () => {
    const a1 = { ...AGENT, id: "a1", paneId: "p1" };
    const a2 = { ...AGENT, id: "a2", paneId: "p2" };
    const groups = view([a2, a1]).groups;
    expect(groups.map((g) => [g.title, g.agents.map((a) => a.id)])).toEqual([
      ["api", ["a1"]],
      ["web", ["a2"]],
    ]);
  });

  test("the dock's panes form a Dock section after the workspaces", () => {
    const docked = { ...AGENT, id: "a3", paneId: "pd" };
    const groups = view([docked], { dockPaneIds: new Set(["pd"]) }).groups;
    expect(groups.map((g) => g.title)).toEqual(["Dock"]);
  });

  test("a workspace with no agents has no section", () => {
    const a2 = { ...AGENT, id: "a2", paneId: "p2" };
    expect(view([a2]).groups.map((g) => g.title)).toEqual(["web"]);
  });

  test("an agent whose pane is unknown goes under Other", () => {
    const lost = { ...AGENT, id: "a9", paneId: "gone" };
    const groups = view([lost]).groups;
    expect(groups.map((g) => [g.title, g.agents.map((a) => a.id)])).toEqual([["Other", ["a9"]]]);
  });

  test("rows keep their urgency order inside a section", () => {
    const first = { ...AGENT, id: "a1", paneId: "p2", state: "blocked" as const };
    const second = { ...AGENT, id: "a2", paneId: "p3", state: "working" as const };
    const groups = view([second, first]).groups;
    expect(groups[0]?.agents.map((a) => a.id)).toEqual(["a1", "a2"]);
  });
});
