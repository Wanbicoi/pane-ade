import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { AcpEntry, AcpSubagent } from "../shared/index.ts";
import { useAcpState } from "./state.ts";
import {
  findSubagent,
  findSubagentPane,
  subagentMenuItems,
  subagentSettingLines,
  subagentStateIcon,
  subagentStateLabel,
  subagentTitle,
  subagentViewState,
} from "./subagent-state.ts";

const running: AcpSubagent = {
  sessionId: "child-abcdef-123",
  parentSessionId: "s1",
  title: "Find callers",
  state: "running",
  cancellable: true,
  configOptions: [],
  cwd: "/work/app",
};

const idle: AcpSubagent = {
  sessionId: "child-2",
  parentSessionId: "s1",
  state: "idle",
  cancellable: false,
  configOptions: [],
};

const reply: AcpEntry = { kind: "message", id: "m1", role: "agent", text: "found three" };

describe("subagent state labels", () => {
  test("the agent's states read as words, and an unknown one as the agent wrote it", () => {
    expect(subagentStateLabel("running")).toBe("Running");
    expect(subagentStateLabel("idle")).toBe("Idle");
    expect(subagentStateLabel("requires_action")).toBe("Needs action");
    expect(subagentStateLabel("unknown")).toBe("Unknown");
    expect(subagentStateLabel("warming_up")).toBe("warming_up");
    expect(subagentStateLabel(undefined)).toBe("State not reported");
  });
});

describe("subagent titles", () => {
  test("a title the chat gave is the name; without one the start of the id names it", () => {
    expect(subagentTitle(running)).toBe("Find callers");
    expect(subagentTitle({ sessionId: "child-abcdef-123", title: "   " })).toBe(
      "Subagent child-ab",
    );
    expect(subagentTitle(idle)).toBe("Subagent child-2");
  });
});

describe("finding a subagent", () => {
  test("a viewer finds its subagent by session id among the chat's, and finds none in an unknown chat", () => {
    expect(findSubagent([running, idle], "child-2")).toBe(idle);
    expect(findSubagent([running, idle], "nobody")).toBeUndefined();
    expect(findSubagent(undefined, "child-2")).toBeUndefined();
  });

  test("a running or blocked state has an icon; an idle, unknown or unreported one has none", () => {
    expect(subagentStateIcon("running")).toEqual({ icon: "loader-circle", state: "working" });
    expect(subagentStateIcon("requires_action")).toEqual({
      icon: "triangle-alert",
      state: "blocked",
    });
    expect(subagentStateIcon("idle")).toBeNull();
    expect(subagentStateIcon("unknown")).toBeNull();
    expect(subagentStateIcon(undefined)).toBeNull();
  });
});

describe("the subagent dropdown", () => {
  test("lists each subagent in the order the agent announced it, with its state", () => {
    expect(subagentMenuItems([running, idle])).toEqual([
      {
        sessionId: "child-abcdef-123",
        title: "Find callers",
        stateLabel: "Running",
        state: "running",
      },
      { sessionId: "child-2", title: "Subagent child-2", stateLabel: "Idle", state: "idle" },
    ]);
  });

  test("a chat without subagents offers none", () => {
    expect(subagentMenuItems([])).toEqual([]);
  });
});

describe("the subagent viewer", () => {
  test("a subagent the chat no longer announces is gone, with no transcript", () => {
    expect(subagentViewState(undefined, [reply])).toEqual({ kind: "gone" });
  });

  test("a subagent that is there shows its title, state and transcript", () => {
    expect(subagentViewState(running, [reply])).toEqual({
      kind: "ready",
      subagent: running,
      title: "Find callers",
      stateLabel: "Running",
      entries: [reply],
      cancellable: true,
    });
  });

  test("a subagent that cannot be cancelled offers no stop", () => {
    const view = subagentViewState(idle, []);
    expect(view.kind === "ready" && view.cancellable).toBe(false);
  });

  test("an idle subagent offers no stop even when it advertised a cancel", () => {
    const view = subagentViewState({ ...idle, cancellable: true }, []);
    expect(view.kind === "ready" && view.cancellable).toBe(false);
  });
});

describe("the subagent store", () => {
  beforeEach(() => {
    useAcpState.setState({ panes: {}, drafts: {}, subagents: {}, subagentEntries: {} });
  });
  afterEach(() => {
    useAcpState.setState({ panes: {}, drafts: {}, subagents: {}, subagentEntries: {} });
  });

  test("a snapshot brings the chat's subagents with it", () => {
    const store = useAcpState.getState();
    store.setSnapshot("p1", {
      status: { state: "ready", resumed: false },
      entries: [],
      commands: [],
      modes: null,
      configOptions: [],
      usage: null,
      subagents: [running],
    });
    expect(useAcpState.getState().subagents.p1).toEqual([running]);
  });

  test("a subagent's transcript upserts by entry id under its chat and session", () => {
    const store = useAcpState.getState();
    store.upsertSubagentEntry("p1", "child-1", reply);
    store.upsertSubagentEntry("p1", "child-1", { ...reply, text: "found three callers" });
    store.upsertSubagentEntry("p2", "child-1", reply);
    expect(useAcpState.getState().subagentEntries.p1?.["child-1"]).toEqual([
      { ...reply, text: "found three callers" },
    ]);
    expect(useAcpState.getState().subagentEntries.p2?.["child-1"]).toEqual([reply]);
  });

  test("a subagent read on its own is listed, and its transcript kept as it stands", () => {
    const store = useAcpState.getState();
    store.setSubagentSnapshot("p1", { subagent: running, entries: [reply] });
    store.setSubagentSnapshot("p1", { subagent: { ...running, state: "idle" }, entries: [reply] });
    expect(useAcpState.getState().subagents.p1).toEqual([{ ...running, state: "idle" }]);
    expect(useAcpState.getState().subagentEntries.p1?.[running.sessionId]).toEqual([reply]);
  });

  test("a push that arrives before a snapshot is kept: the newer entry wins, and none is dropped", () => {
    const store = useAcpState.getState();
    const early = { ...reply, id: "r2", text: "pushed during the read" };
    const onlyHere = { ...reply, id: "r3", text: "pushed after the read" };
    store.upsertSubagentEntry("p1", running.sessionId, reply);
    store.upsertSubagentEntry("p1", running.sessionId, early);
    store.upsertSubagentEntry("p1", running.sessionId, onlyHere);
    // The read was taken before the first two pushes were applied: it knows r1 only, and an older r2.
    store.setSubagentSnapshot("p1", {
      subagent: running,
      entries: [reply, { ...early, text: "older read" }],
    });
    expect(useAcpState.getState().subagentEntries.p1?.[running.sessionId]).toEqual([
      reply,
      early,
      onlyHere,
    ]);
  });

  test("an entry the read has and the store does not is added, after the store's order", () => {
    const store = useAcpState.getState();
    const fromRead = { ...reply, id: "r9", text: "only in the read" };
    store.upsertSubagentEntry("p1", running.sessionId, reply);
    store.setSubagentSnapshot("p1", { subagent: running, entries: [fromRead, reply] });
    expect(useAcpState.getState().subagentEntries.p1?.[running.sessionId]).toEqual([
      fromRead,
      reply,
    ]);
  });

  test("an empty list of subagents drops their transcripts", () => {
    const store = useAcpState.getState();
    store.setSubagentSnapshot("p1", { subagent: running, entries: [reply] });
    store.setSubagents("p1", []);
    expect(useAcpState.getState().subagents.p1).toEqual([]);
    expect(useAcpState.getState().subagentEntries.p1).toBeUndefined();
  });

  test("forgetting a chat drops its subagents", () => {
    const store = useAcpState.getState();
    store.setSubagentSnapshot("p1", { subagent: running, entries: [reply] });
    store.forget("p1");
    expect(useAcpState.getState().subagents.p1).toBeUndefined();
    expect(useAcpState.getState().subagentEntries.p1).toBeUndefined();
  });
});

describe("the subagent settings", () => {
  test("a select shows the name of its current value, a boolean On or Off", () => {
    expect(
      subagentSettingLines([
        {
          id: "model",
          type: "select",
          name: "Model",
          current: "opus",
          values: [
            { value: "sonnet", name: "Sonnet" },
            { value: "opus", name: "Opus" },
          ],
        },
        { id: "fast", type: "boolean", name: "Fast mode", current: false },
      ]),
    ).toEqual([
      { id: "model", label: "Model", value: "Opus" },
      { id: "fast", label: "Fast mode", value: "Off" },
    ]);
  });

  test("a select whose current value is not offered shows the value as written", () => {
    expect(
      subagentSettingLines([
        { id: "effort", type: "select", name: "Effort", current: "xhigh", values: [] },
      ]),
    ).toEqual([{ id: "effort", label: "Effort", value: "xhigh" }]);
  });
});

describe("findSubagentPane", () => {
  const viewer = (id: string, parentPane: string, sessionId: string) => ({
    id,
    type: "subagent",
    config: { parentPane, sessionId },
  });

  test("finds the viewer of this chat's subagent", () => {
    const panes = [
      { id: "chat", type: "acp", config: {} },
      viewer("v1", "chat", "child-a"),
      viewer("v2", "chat", "child-b"),
    ];
    expect(findSubagentPane(panes, "chat", "child-b")?.id).toBe("v2");
  });

  test("a viewer of another chat or another subagent does not match", () => {
    const panes = [viewer("v1", "other-chat", "child-a"), viewer("v2", "chat", "child-b")];
    expect(findSubagentPane(panes, "chat", "child-a")).toBeUndefined();
  });

  test("a pane of another type with the same config does not match", () => {
    const panes = [{ id: "x", type: "terminal", config: { parentPane: "chat", sessionId: "c" } }];
    expect(findSubagentPane(panes, "chat", "c")).toBeUndefined();
  });
});
