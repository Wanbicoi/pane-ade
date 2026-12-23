import { describe, expect, test } from "bun:test";
import type { OscReport } from "@pane-ade/contracts/terminal";
import type { AcpEntry, AcpStatus, AcpSubagent } from "../shared/contract/index.ts";
import { reportAgentState } from "./agent-report.ts";

function harness() {
  const reports: { paneId: string; report: OscReport }[] = [];
  const traces: [string, Record<string, unknown>][] = [];
  let status: (e: { paneId: string; status: AcpStatus }) => void = () => {};
  let entry: (e: { paneId: string; entry: AcpEntry }) => void = () => {};
  let reset: (e: { paneId: string; entries: never[] }) => void = () => {};
  let subagents: (e: { paneId: string; subagents: AcpSubagent[] }) => void = () => {};
  reportAgentState(
    {
      onStatus: (h) => {
        status = h;
        return () => {};
      },
      onEntry: (h) => {
        entry = h;
        return () => {};
      },
      onEntries: (h) => {
        reset = h;
        return () => {};
      },
      onSubagents: (h) => {
        subagents = h;
        return () => {};
      },
    },
    {
      handleReport: async (paneId, report) => {
        reports.push({ paneId, report });
      },
    },
    () => {},
    (message, fields) => traces.push([message, fields]),
  );
  const setStatus = (state: AcpStatus["state"], agent?: string) =>
    status({ paneId: "p", status: { state, resumed: false, ...(agent ? { agent } : {}) } });
  const setSubagents = (...states: string[]) =>
    subagents({
      paneId: "p",
      subagents: states.map((state, i) => ({
        sessionId: `s${i}`,
        parentSessionId: "root",
        state,
        cancellable: false,
        configOptions: [],
      })),
    });
  return { reports, traces, setStatus, setSubagents, entry, reset, status };
}

const states = (reports: { report: OscReport }[]) => reports.map((r) => r.report.state);
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("reportAgentState", () => {
  test("a turn goes idle, working, done", async () => {
    const h = harness();
    h.setStatus("ready", "claude");
    h.setStatus("busy");
    h.setStatus("ready");
    await flush();
    expect(states(h.reports)).toEqual(["idle", "working", "done"]);
    expect(h.reports[2]?.report.app).toBe("claude");
  });

  test("a finished turn keeps working while a subagent runs, then goes done", async () => {
    const h = harness();
    h.setStatus("ready");
    h.setStatus("busy");
    h.setSubagents("running", "idle");
    h.setStatus("ready");
    h.setSubagents("idle", "idle");
    await flush();
    expect(states(h.reports)).toEqual(["idle", "working", "working", "working", "done"]);
    expect(h.reports[2]?.report.msg).toBe("1 subagent running");
  });

  test("a subagent running while the chat is idle shows working", async () => {
    const h = harness();
    h.setStatus("ready");
    h.setSubagents("running", "running");
    await flush();
    expect(states(h.reports)).toEqual(["idle", "working"]);
    expect(h.reports[1]?.report.msg).toBe("2 subagents running");
  });

  test("every report carries the session title, and a cleared title leaves it off", async () => {
    const h = harness();
    h.status({ paneId: "p", status: { state: "ready", resumed: false, title: "Fix the parser" } });
    h.status({ paneId: "p", status: { state: "busy", resumed: false, title: "Fix the parser" } });
    h.status({ paneId: "p", status: { state: "busy", resumed: false } });
    await flush();
    expect(h.reports.map((r) => r.report.title)).toEqual([
      "Fix the parser",
      "Fix the parser",
      undefined,
    ]);
  });

  test("a waiting permission blocks until it is answered", async () => {
    const h = harness();
    h.setStatus("ready");
    h.setStatus("busy");
    h.entry({
      paneId: "p",
      entry: { kind: "permission", id: "e1", title: "Run ls", options: [] },
    });
    h.entry({
      paneId: "p",
      entry: { kind: "permission", id: "e1", title: "Run ls", options: [], outcome: "allow" },
    });
    await flush();
    expect(states(h.reports)).toEqual(["idle", "working", "blocked", "working"]);
    expect(h.reports[2]?.report).toMatchObject({ kind: "permission", msg: "Run ls" });
  });

  test("an error, a close and a reset report their state", async () => {
    const h = harness();
    h.setStatus("error");
    h.setStatus("closed");
    h.setStatus("ready");
    h.reset({ paneId: "p", entries: [] });
    await flush();
    expect(states(h.reports)).toEqual(["error", "clear", "idle", "clear"]);
  });

  test("a working turn reports the running tool and the plan's progress", async () => {
    const h = harness();
    h.setStatus("ready");
    h.setStatus("busy");
    h.entry({
      paneId: "p",
      entry: {
        kind: "plan",
        id: "plan",
        steps: [
          { text: "Read", status: "completed", priority: "medium" },
          { text: "Edit", status: "in_progress", priority: "medium" },
        ],
      },
    });
    h.entry({
      paneId: "p",
      entry: {
        kind: "tool",
        id: "t1",
        title: "Edit a.ts",
        toolKind: "edit",
        status: "in_progress",
        content: [],
        paths: [],
      },
    });
    h.setStatus("ready");
    await flush();
    const last = (n: number) => h.reports[h.reports.length - n]?.report;
    expect(last(3)).toMatchObject({ state: "working", msg: "Edit", progress: 50 });
    expect(last(2)).toMatchObject({ state: "working", msg: "Edit a.ts", progress: 50 });
    expect(last(1)).toEqual({ state: "done" });
  });

  test("each report and the session closing leave a trace with the pane id", async () => {
    const h = harness();
    h.setStatus("ready", "codex");
    h.setStatus("closed");
    await flush();
    expect(h.traces).toEqual([
      ["acp.report-sent", { paneId: "p", state: "idle" }],
      ["acp.session-closed", { paneId: "p", followed: true }],
      ["acp.report-sent", { paneId: "p", state: "clear" }],
    ]);
  });

  test("an error carries its reason", async () => {
    const h = harness();
    h.status({ paneId: "p", status: { state: "error", resumed: false, error: "spawn failed" } });
    await flush();
    expect(h.reports[0]?.report).toMatchObject({ state: "error", msg: "spawn failed" });
  });
});
