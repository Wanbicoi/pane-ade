import { describe, expect, test } from "bun:test";
import type { AgentRecordView } from "../shared/index.ts";
import { agentDots } from "./agent-dots.ts";
import { agentsView } from "./state.ts";

function agent(id: string, patch: Partial<AgentRecordView>): AgentRecordView {
  return {
    id,
    paneId: "p1",
    recordId: null,
    app: null,
    title: null,
    msg: null,
    kind: null,
    progress: null,
    state: "idle",
    firstSeenAt: 0,
    lastSeenAt: 0,
    ...patch,
  };
}

function view(agents: AgentRecordView[]) {
  return agentsView({
    agents,
    panes: [],
    dockPaneIds: new Set(),
    workspaces: [],
    firstWorkspaceId: undefined,
    thisWorkspaceOnly: false,
  });
}

describe("agentDots", () => {
  test("one dot per agent pane, most urgent first", () => {
    const dots = agentDots(
      view([
        agent("a", { paneId: "p1", state: "done", app: "claude" }),
        agent("b", { paneId: "p2", state: "blocked", title: "fix tests" }),
        agent("c", { paneId: "p2", recordId: "sub", state: "working" }),
      ]),
    );

    expect(dots).toEqual([
      { paneId: "p2", state: "blocked", name: "fix tests", title: "fix tests: blocked" },
      { paneId: "p1", state: "done", name: "claude", title: "claude: done" },
    ]);
  });

  test("a finished pane with a working subagent shows partial", () => {
    const dots = agentDots(
      view([
        agent("a", { paneId: "p1", state: "done" }),
        agent("b", { paneId: "p1", recordId: "sub", state: "working" }),
      ]),
    );

    expect(dots).toEqual([
      { paneId: "p1", state: "partial", name: "agent", title: "agent: partial" },
    ]);
  });

  test("no agents, no dots", () => {
    expect(agentDots(view([]))).toEqual([]);
  });
});
