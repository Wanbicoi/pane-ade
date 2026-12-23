import type { AgentsService } from "@pane-ade/contracts/agents";
import type { OscReport } from "@pane-ade/contracts/terminal";
import { errorMessage } from "@pane-ade/sdk";
import type { PaneLogFields } from "@pane-ade/sdk/server";
import type { AcpEntry, AcpService } from "../shared/contract/index.ts";

type SessionSignalSource = Pick<AcpService, "onStatus" | "onEntry" | "onEntries" | "onSubagents">;

interface PaneState {
  state: "starting" | "ready" | "busy" | "error" | "closed";
  agent: string | undefined;
  title: string | undefined;
  /** A turn has run since the session started, so `ready` means it finished. */
  turned: boolean;
  waiting: Map<string, { kind: "permission" | "question"; msg: string }>;
  running: Map<string, string>;
  /** How many of the chat's subagents the agent reports as running. */
  subagentsRunning: number;
  plan: { done: number; total: number; current: string | undefined } | undefined;
  error: string | undefined;
}

// @unit acp.report-agent-state Show an agent session in the agents pane
// Reports what a terminal agent reports (idle, working, blocked, done, error),
// so the agents pane, pane header badge and search treat both alike. A chat
// stays `working` after its turn ends while any subagent runs. A report
// carries the session's title when the agent has named it. Reports are
// sent on one serialized tail so they apply in event order; errors are logged
// and never thrown.
export function reportAgentState(
  source: SessionSignalSource,
  sink: Pick<AgentsService, "handleReport">,
  log: (message: string) => void,
  trace: (message: string, fields: PaneLogFields) => void = () => undefined,
): () => void {
  const panes = new Map<string, PaneState>();
  let tail: Promise<void> = Promise.resolve();

  const send = (paneId: string, report: OscReport): void => {
    trace("acp.report-sent", { paneId, state: report.state, kind: report.kind });
    const task = (): Promise<void> => {
      // @call agent.handle-report Apply an agent's state report
      return sink.handleReport(paneId, report);
    };
    tail = tail.then(task, task).catch((error: unknown) => {
      log(`agent report failed: ${errorMessage(error)}`);
    });
  };

  const report = (paneId: string, pane: PaneState): void => {
    const app = pane.agent;
    const first = pane.waiting.values().next().value;
    const named = {
      ...(app !== undefined && app !== "" ? { app } : {}),
      ...(pane.title !== undefined ? { title: pane.title } : {}),
    };
    const plan = pane.plan;
    const progress =
      plan && plan.total > 0 ? { progress: Math.round((plan.done / plan.total) * 100) } : {};
    if (pane.state === "error") {
      send(paneId, { state: "error", ...(pane.error ? { msg: pane.error } : {}), ...named });
    } else if (first) {
      send(paneId, { state: "blocked", kind: first.kind, msg: first.msg, ...progress, ...named });
    } else if (pane.state === "busy" || pane.subagentsRunning > 0) {
      const count = pane.subagentsRunning;
      const subagents = `${count} subagent${count === 1 ? "" : "s"} running`;
      const doing =
        [...pane.running.values()].pop() ?? plan?.current ?? (count > 0 ? subagents : "");
      send(paneId, { state: "working", ...(doing ? { msg: doing } : {}), ...progress, ...named });
    } else {
      send(paneId, { state: pane.state === "ready" && pane.turned ? "done" : "idle", ...named });
    }
  };

  const follow = (paneId: string, entry: AcpEntry): void => {
    const pane = panes.get(paneId);
    if (!pane) return;
    if (entry.kind === "tool") {
      if (entry.status === "pending" || entry.status === "in_progress") {
        pane.running.set(entry.id, entry.title);
      } else {
        pane.running.delete(entry.id);
      }
      report(paneId, pane);
      return;
    }
    if (entry.kind === "plan") {
      pane.plan = {
        done: entry.steps.filter((step) => step.status === "completed").length,
        total: entry.steps.length,
        current: entry.steps.find((step) => step.status === "in_progress")?.text,
      };
      report(paneId, pane);
      return;
    }
    if (entry.kind !== "permission" && entry.kind !== "question") return;
    if (entry.outcome === undefined) {
      const msg = entry.kind === "permission" ? entry.title : entry.message;
      pane.waiting.set(entry.id, { kind: entry.kind, msg });
    } else {
      pane.waiting.delete(entry.id);
    }
    report(paneId, pane);
  };

  const offs = [
    source.onStatus(({ paneId, status }) => {
      if (status.state === "closed") {
        trace("acp.session-closed", { paneId, followed: panes.has(paneId) });
        panes.delete(paneId);
        send(paneId, { state: "clear" });
        return;
      }
      const pane = panes.get(paneId) ?? {
        state: status.state,
        agent: undefined,
        title: undefined,
        turned: false,
        waiting: new Map(),
        running: new Map(),
        subagentsRunning: 0,
        plan: undefined,
        error: undefined,
      };
      pane.state = status.state;
      pane.agent = status.agent ?? pane.agent;
      pane.title = status.title;
      pane.error = status.error;
      if (status.state === "busy") pane.turned = true;
      // A finished turn leaves nothing to answer, nothing running, and no plan to track.
      if (status.state !== "busy") {
        pane.waiting.clear();
        pane.running.clear();
        pane.plan = undefined;
      }
      panes.set(paneId, pane);
      report(paneId, pane);
    }),
    source.onSubagents(({ paneId, subagents }) => {
      const pane = panes.get(paneId);
      if (!pane) return;
      const running = subagents.filter((one) => one.state === "running").length;
      if (running === pane.subagentsRunning) return;
      pane.subagentsRunning = running;
      report(paneId, pane);
    }),
    source.onEntry(({ paneId, entry }) => follow(paneId, entry)),
    source.onEntries(({ paneId, entries }) => {
      panes.delete(paneId);
      send(paneId, { state: "clear" });
      for (const entry of entries) follow(paneId, entry);
    }),
  ];

  return () => {
    for (const off of offs) off();
  };
}
