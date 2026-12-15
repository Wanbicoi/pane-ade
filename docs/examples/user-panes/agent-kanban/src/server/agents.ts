import type { AgentRecordView } from "@pane-ade/contracts/agents";
import type { PaneSite, Snapshot } from "../shared/index.ts";
import { snapshotSchema } from "../shared/record.ts";

/** What a row of the agents pane shows; two records of one pane that show the same are one. */
const visibleReport = (agent: AgentRecordView): string =>
  JSON.stringify([agent.state, agent.app, agent.title, agent.msg, agent.kind, agent.progress]);

/**
 * The records the agents pane lists as rows: a pane's own record (no id) leads, and a record
 * showing what an earlier one of its pane already shows is dropped. Subagents stay.
 */
export function rowsOf(agents: readonly AgentRecordView[]): AgentRecordView[] {
  const ordered = [...agents].sort(
    (a, b) => Number(a.recordId !== null) - Number(b.recordId !== null),
  );
  const seen = new Set<string>();
  const kept = new Set<string>();
  for (const agent of ordered) {
    const key = `${agent.paneId}\n${visibleReport(agent)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.add(agent.id);
  }
  return agents.filter((agent) => kept.has(agent.id));
}

export function snapshotOf(agent: AgentRecordView, site: PaneSite): Snapshot {
  return {
    paneId: agent.paneId,
    recordId: agent.recordId,
    title: agent.title,
    app: agent.app,
    kind: agent.kind,
    progress: agent.progress,
    state: agent.state,
    place: site.place,
    workspaceId: site.workspaceId,
    reopenedAs: null,
    reopening: null,
  };
}

/** Read a stored snapshot back, refusing a row some other version of the pane wrote. */
export function parseSnapshot(text: string): Snapshot {
  return snapshotSchema.parse(JSON.parse(text));
}
