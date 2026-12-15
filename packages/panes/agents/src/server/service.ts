import type { OscReport } from "@pane-ade/contracts/terminal";
import type { PaneLogFields } from "@pane-ade/sdk/server";
import type { AgentRecordView, AgentsService } from "../shared/index.ts";
import { type AgentDb, parseAgentRecordRow } from "./store.ts";

const RECORDS_PER_PANE_CAP = 256;

const TRANSIENT_STATES = new Set(["working", "blocked"]);

type PaneRecords = Map<string, AgentRecordView>;

type Trace = (message: string, fields: PaneLogFields) => void;

export class AgentService implements AgentsService {
  private records = new Map<string, PaneRecords>();
  private listeners = new Set<(agents: AgentRecordView[]) => void>();
  /** Finished record ids that already saw one shell prompt. In memory only. */
  private outlivedPrompt = new Set<string>();

  constructor(
    private readonly db: AgentDb,
    private readonly now: () => number = Date.now,
    private readonly trace: Trace = () => undefined,
  ) {}

  // @unit agent.init Load persisted agent records
  async init(): Promise<void> {
    const rows = await this.db.selectFrom("agent_records").selectAll().execute();
    this.records.clear();
    for (const raw of rows) {
      // @call agent.parse-record-row Reject rows this version cannot read
      const row = parseAgentRecordRow(raw);
      // NOTE: A row this version cannot read (written by another build) is dropped
      // rather than failing the whole boot.
      if (!row) continue;
      const pane = this.records.get(row.pane_id) ?? new Map();
      pane.set(row.record_id ?? "", {
        id: row.id,
        paneId: row.pane_id,
        recordId: row.record_id,
        app: row.app,
        title: row.title,
        msg: row.msg,
        kind: row.kind,
        progress: row.progress,
        state: row.state,
        firstSeenAt: row.first_seen_at,
        lastSeenAt: row.last_seen_at,
      });
      this.records.set(row.pane_id, pane);
    }
    // NOTE: Closing pane-ade kills every PTY and this process with them, so the
    // exits and prompts that would retire these records were never delivered.
    // Nothing persisted can still be true: start every pane clean.
    for (const paneId of [...this.records.keys()]) {
      // @call agent.handle-reset Forget the pane's agents
      await this.handleReset(paneId);
    }
  }

  // @unit agent.on-change Subscribe to agent changes
  onChange(listener: (agents: AgentRecordView[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // @unit agent.notify Notify agent listeners
  private notify(): void {
    // @call agent.list List agents
    const agents = this.snapshot();
    for (const listener of this.listeners) listener(agents);
  }

  // @unit agent.handle-report Apply an OSC 7501 report
  // Replaces the record for the report id, enforces the per-pane
  // cap, persists it, and notifies subscribers when it changed.
  async handleReport(paneId: string, report: OscReport): Promise<void> {
    this.trace("agents.report", {
      paneId,
      recordId: report.id,
      state: report.state,
      paneKnown: this.records.has(paneId),
    });
    if (report.state === "clear") {
      // @call agent.clear-records Clear records
      await this.clearRecords(paneId, report.id);
      return;
    }

    const pane = this.records.get(paneId) ?? new Map<string, AgentRecordView>();
    const recordId = report.id ?? "";
    const now = this.now();
    const existing = pane.get(recordId);

    const view: AgentRecordView = {
      id: `${paneId}:${recordId}`,
      paneId,
      recordId: recordId || null,
      app: report.app ?? null,
      title: report.title ?? null,
      msg: report.msg ?? null,
      kind: report.state === "blocked" ? (report.kind ?? null) : null,
      progress:
        report.state === "working" || report.state === "blocked" ? (report.progress ?? null) : null,
      state: report.state,
      firstSeenAt: existing?.firstSeenAt ?? now,
      lastSeenAt: now,
    };

    const unchanged =
      existing !== undefined &&
      existing.state === view.state &&
      existing.app === view.app &&
      existing.title === view.title &&
      existing.msg === view.msg &&
      existing.kind === view.kind &&
      existing.progress === view.progress;

    pane.set(recordId, view);
    this.outlivedPrompt.delete(view.id);
    // @call agent.evict-beyond-cap Enforce record cap
    this.evictBeyondCap(paneId, pane);
    this.records.set(paneId, pane);

    await this.db
      .insertInto("agent_records")
      .values({
        id: view.id,
        pane_id: paneId,
        record_id: view.recordId,
        app: view.app,
        title: view.title,
        msg: view.msg,
        kind: view.kind,
        progress: view.progress,
        state: view.state,
        first_seen_at: view.firstSeenAt,
        last_seen_at: view.lastSeenAt,
      })
      .onConflict((oc) =>
        oc.column("id").doUpdateSet({
          app: view.app,
          title: view.title,
          msg: view.msg,
          kind: view.kind,
          progress: view.progress,
          state: view.state,
          last_seen_at: view.lastSeenAt,
        }),
      )
      .execute();

    if (!unchanged) {
      // @call agent.notify Notify listeners
      this.notify();
    }
  }

  // @unit agent.clear-records Clear agent records
  private async clearRecords(paneId: string, id?: string): Promise<void> {
    const pane = this.records.get(paneId);
    if (!pane || pane.size === 0) return;

    if (id === undefined) {
      for (const recordId of pane.keys()) this.outlivedPrompt.delete(`${paneId}:${recordId}`);
      this.records.delete(paneId);
      await this.db.deleteFrom("agent_records").where("pane_id", "=", paneId).execute();
    } else {
      const doomed: string[] = [];
      for (const recordId of pane.keys()) {
        if (recordId === id || recordId.startsWith(`${id}/`)) doomed.push(recordId);
      }
      for (const recordId of doomed) {
        pane.delete(recordId);
        this.outlivedPrompt.delete(`${paneId}:${recordId}`);
      }
      if (doomed.length > 0) {
        await this.db
          .deleteFrom("agent_records")
          .where(
            "id",
            "in",
            doomed.map((recordId) => `${paneId}:${recordId}`),
          )
          .execute();
      }
    }
    // @call agent.notify Notify listeners
    this.notify();
  }

  // @unit agent.handle-prompt Handle a new shell prompt
  async handlePrompt(paneId: string): Promise<void> {
    // @call agent.retire-records Retire records whose command ended
    await this.retire(paneId, "prompt");
  }

  // @unit agent.handle-exit Handle process exit
  async handleExit(paneId: string): Promise<void> {
    // @call agent.retire-records Retire records whose command ended
    await this.retire(paneId, "exit");
  }

  // @unit agent.handle-reset Reset a pane's records
  async handleReset(paneId: string): Promise<void> {
    this.trace("agents.reset", { paneId, records: this.records.get(paneId)?.size ?? 0 });
    for (const recordId of this.records.get(paneId)?.keys() ?? []) {
      this.outlivedPrompt.delete(`${paneId}:${recordId}`);
    }
    this.records.delete(paneId);
    await this.db.deleteFrom("agent_records").where("pane_id", "=", paneId).execute();
    // @call agent.notify Notify listeners
    this.notify();
  }

  // @unit agent.retire-records Retire the records whose command ended
  // A shell prompt proves the foreground agent exited. Idle, working and
  // blocked records die with it. A finished (done, error) record outlives its
  // first prompt so the result stays visible, and goes at the next one. An
  // exit keeps finished records: the pane is going away on its own.
  private async retire(paneId: string, trigger: "prompt" | "exit"): Promise<void> {
    const pane = this.records.get(paneId);
    if (!pane) return;
    this.trace("agents.retire", { paneId, trigger, records: pane.size });
    const doomed: string[] = [];
    for (const [recordId, view] of pane) {
      if (view.state === "idle" || TRANSIENT_STATES.has(view.state)) {
        doomed.push(recordId);
      } else if (trigger === "prompt") {
        if (this.outlivedPrompt.has(view.id)) doomed.push(recordId);
        else this.outlivedPrompt.add(view.id);
      }
    }
    if (doomed.length === 0) return;
    for (const recordId of doomed) {
      pane.delete(recordId);
      this.outlivedPrompt.delete(`${paneId}:${recordId}`);
    }
    await this.db
      .deleteFrom("agent_records")
      .where(
        "id",
        "in",
        doomed.map((recordId) => `${paneId}:${recordId}`),
      )
      .execute();
    // @call agent.notify Notify listeners
    this.notify();
  }

  // @unit agent.drop-all-transient Retire the live records of every pane
  // Used when the terminal process restarted: every PTY it held is gone,
  // so no pane's working or blocked records can still be true.
  async dropAllTransient(): Promise<void> {
    for (const paneId of [...this.records.keys()]) {
      // @call agent.retire-records Retire records whose command ended
      await this.retire(paneId, "exit");
    }
  }

  // @unit agent.evict-beyond-cap Enforce the per-pane record cap
  private evictBeyondCap(paneId: string, pane: PaneRecords): void {
    if (pane.size <= RECORDS_PER_PANE_CAP) return;
    const candidates = [...pane.entries()]
      .filter(([recordId]) => recordId !== "")
      .sort((a, b) => a[1].lastSeenAt - b[1].lastSeenAt);
    while (pane.size > RECORDS_PER_PANE_CAP && candidates.length > 0) {
      const next = candidates.shift();
      if (!next) break;
      const [recordId] = next;
      if (pane.delete(recordId)) {
        void this.db
          .deleteFrom("agent_records")
          .where("id", "=", `${paneId}:${recordId}`)
          .execute()
          .catch(() => {});
      }
    }
  }

  // @unit agent.list List agents
  async list(): Promise<AgentRecordView[]> {
    // @call agent.snapshot Read the current records
    return this.snapshot();
  }

  // @unit agent.snapshot Read the current records in pane then record order
  private snapshot(): AgentRecordView[] {
    const out: AgentRecordView[] = [];
    for (const pane of this.records.values()) {
      for (const view of pane.values()) {
        // @call agent.inherited-app Inherit app name
        out.push(view.app === null ? { ...view, app: inheritedApp(pane, view.recordId) } : view);
      }
    }
    return out.sort(
      (a, b) =>
        a.paneId.localeCompare(b.paneId) || (a.recordId ?? "").localeCompare(b.recordId ?? ""),
    );
  }
}

// @unit agent.inherited-app Resolve the inherited app name
function inheritedApp(pane: PaneRecords, recordId: string | null): string | null {
  if (recordId === null) return null;
  const segments = recordId.split("/");
  for (let depth = segments.length - 1; depth >= 0; depth--) {
    const ancestorId = segments.slice(0, depth).join("/");
    const ancestor = pane.get(ancestorId);
    if (ancestor?.app) return ancestor.app;
  }
  return pane.get("")?.app ?? null;
}
