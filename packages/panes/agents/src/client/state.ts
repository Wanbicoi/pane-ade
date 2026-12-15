import type { AgentState } from "@pane-ade/contracts/terminal";
import { create } from "zustand";
import type { AgentRecordView } from "../shared/index.ts";

/** What a row or a pane header shows: an agent's state, or `partial` when a finished pane still has a live subagent. */
export type DisplayState = AgentState | "partial";

/** NOTE: Most urgent first: a blocked agent needs a person before anything else does. */
export const STATE_ORDER: Record<DisplayState, number> = {
  blocked: 0,
  error: 1,
  working: 2,
  partial: 2,
  done: 3,
  idle: 4,
};

/**
 * What makes two records one agent. A titled record is its app, title and state:
 * the same session reported with and without an id, or with other progress, is one agent.
 * A record that shows another state is a different agent (a subagent still working).
 * An untitled record is one agent only when it shows the same thing.
 */
const sameAgent = (a: AgentRecordView): string =>
  a.title !== null && a.title !== ""
    ? JSON.stringify([a.app, a.title, a.state])
    : JSON.stringify([a.state, a.app, a.msg, a.kind, a.progress]);

// @unit agent.fold-repeats Fold a pane's repeated reports into one row
// The pane's own record (no id) leads; a record that is the same agent as an earlier
// one of its pane is dropped. Differing records (subagents) stay.
function foldRepeats(agents: readonly AgentRecordView[]): AgentRecordView[] {
  const ordered = [...agents].sort(
    (a, b) => Number(a.recordId !== null) - Number(b.recordId !== null),
  );
  const seen = new Set<string>();
  const kept = new Set<string>();
  for (const agent of ordered) {
    const key = `${agent.paneId}\n${sameAgent(agent)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.add(agent.id);
  }
  return agents.filter((agent) => kept.has(agent.id));
}

// @unit agent.sort-by-urgency Order rows by state, keeping the list order within a state
// Only the state ranks a row. A report's time is not a key: it changes on every
// report, and rows of one state would swap places each time. `sort` is stable,
// so the server's pane then record order breaks ties.
function sortByUrgency(agents: readonly AgentRecordView[]): AgentRecordView[] {
  return [...agents].sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]);
}

// @unit agent.filter-workspace Keep the agents whose pane belongs to the current workspace
// Client side only: the server still sends every agent. `paneIds` is the set of
// panes the current workspace shows (its own plus the dock's).
function filterToPanes(
  agents: readonly AgentRecordView[],
  paneIds: ReadonlySet<string>,
): AgentRecordView[] {
  return agents.filter((agent) => paneIds.has(agent.paneId));
}

/** One section of the grouped list: the agents of one workspace, or of the dock. */
export interface AgentGroup {
  key: string;
  title: string;
  agents: AgentRecordView[];
}

interface GroupInput {
  agents: readonly AgentRecordView[];
  /** A pane's surface is its workspace's id on a workspace surface. */
  panes: readonly { id: string; surfaceId: string }[];
  dockPaneIds: ReadonlySet<string>;
  workspaces: readonly { id: string; name: string }[];
  /** The workspace that leads the list; undefined when the shell has none. */
  firstWorkspaceId?: string;
}

// @unit agent.group-by-workspace Split the rows into one section per workspace, the dock last
// Each agent goes under the workspace its pane is in; the dock's panes form one
// section. The shell's workspace leads, then the others in listed order. A section
// keeps the row order it arrives in, so urgency still orders the rows inside it.
function groupByWorkspace({
  agents,
  panes,
  dockPaneIds,
  workspaces,
  firstWorkspaceId,
}: GroupInput): AgentGroup[] {
  const workspaceOfPane = new Map(panes.map((pane) => [pane.id, pane.surfaceId]));
  const ordered = [
    ...workspaces.filter((workspace) => workspace.id === firstWorkspaceId),
    ...workspaces.filter((workspace) => workspace.id !== firstWorkspaceId),
  ];
  const sections = new Map<string, AgentGroup>(
    ordered.map((workspace) => [
      workspace.id,
      { key: workspace.id, title: workspace.name, agents: [] },
    ]),
  );
  const dock: AgentGroup = { key: "dock", title: "Dock", agents: [] };
  const other: AgentGroup = { key: "other", title: "Other", agents: [] };
  for (const agent of agents) {
    if (dockPaneIds.has(agent.paneId)) {
      dock.agents.push(agent);
      continue;
    }
    const workspaceId = workspaceOfPane.get(agent.paneId);
    const section = workspaceId === undefined ? undefined : sections.get(workspaceId);
    (section ?? other).agents.push(agent);
  }
  return [...sections.values(), dock, other].filter((group) => group.agents.length > 0);
}

/** What the agents pane shows: the rows in display order, their workspace sections and the lead rows. */
export interface AgentsView {
  rows: AgentRecordView[];
  groups: AgentGroup[];
  leadIds: Set<string>;
  /** The state each pane with an own record shows, from `paneStatus`. */
  paneStates: ReadonlyMap<string, DisplayState>;
}

const FINISHED = new Set<AgentRecordView["state"]>(["done", "error", "idle"]);

// @unit agent.pane-state Derive a pane's state from its own record and its live sub-records
// The pane's own record leads, so a finished own record is what a pane shows. A live
// subagent still shows through: a blocked one makes the pane blocked, a working one makes
// a finished pane partial. Undefined when the pane has no own record.
export function paneStatus(
  agents: readonly AgentRecordView[],
  paneId: string,
): DisplayState | undefined {
  const own = agents.find((a) => a.paneId === paneId && a.recordId === null);
  if (!own) return undefined;
  const subs = agents.filter((a) => a.paneId === paneId && a.recordId !== null);
  if (subs.some((a) => a.state === "blocked")) return "blocked";
  if (FINISHED.has(own.state) && subs.some((a) => a.state === "working")) return "partial";
  return own.state;
}

interface ViewInput extends GroupInput {
  agents: readonly AgentRecordView[];
  /** Keep only the agents whose pane is in the shell's workspace, or in the dock. */
  thisWorkspaceOnly: boolean;
}

// @unit agent.view Derive the rows, the workspace sections and the lead rows the pane shows
// A pure derivation, so the pane and its css-hooks scenario share one model.
export function agentsView({
  agents,
  panes,
  dockPaneIds,
  workspaces,
  firstWorkspaceId,
  thisWorkspaceOnly,
}: ViewInput): AgentsView {
  const scoped = thisWorkspaceOnly
    ? // @call agent.filter-workspace Keep the agents whose pane belongs to the current workspace
      filterToPanes(
        agents,
        new Set([
          ...panes.filter((pane) => pane.surfaceId === firstWorkspaceId).map((pane) => pane.id),
          ...dockPaneIds,
        ]),
      )
    : agents;
  // @call agent.fold-repeats Fold a pane's repeated reports into one row
  // @call agent.sort-by-urgency Order the rows by state, not by report time
  const rows = sortByUrgency(foldRepeats(scoped));
  const paneStates = new Map<string, DisplayState>();
  for (const paneId of new Set(scoped.map((agent) => agent.paneId))) {
    // @call agent.pane-state Derive the pane's state from its records
    const state = paneStatus(scoped, paneId);
    if (state !== undefined) paneStates.set(paneId, state);
  }
  return {
    rows,
    // @call agent.group-by-workspace Show one section per workspace, the dock last
    groups: groupByWorkspace({ agents: rows, panes, dockPaneIds, workspaces, firstWorkspaceId }),
    // Focus belongs to a pane: only its first (most urgent) row is highlighted.
    leadIds: leadRowIds(rows),
    paneStates,
  };
}

/**
 * The one row per pane that stands for it: the pane's own record (no id), else
 * its first row in list order. Focus highlights it; the rest are sub-rows.
 */
function leadRowIds(rows: readonly AgentRecordView[]): Set<string> {
  const leads = new Map<string, string>();
  for (const row of rows) {
    if (row.recordId === null && !leads.has(row.paneId)) leads.set(row.paneId, row.id);
  }
  for (const row of rows) {
    if (!leads.has(row.paneId)) leads.set(row.paneId, row.id);
  }
  return new Set(leads.values());
}

interface AgentsState {
  agents: AgentRecordView[];
  error: string | null;
  set(agents: AgentRecordView[]): void;
  setError(error: string): void;
}

/*
 * NOTE: The pane's own client state: the full agent list, replaced whenever the
 * server pushes `agents.changed` or the shell reconnects and the list is
 * fetched again. Kept out of the kernel store because only this pane reads it.
 */
export const useAgents = create<AgentsState>((set) => ({
  agents: [],
  error: null,
  set: (agents) => set({ agents, error: null }),
  setError: (error) => set({ error }),
}));

/** The switch the agents pane's header shows for one pane. */
interface AgentsPaneChoices {
  grouped: boolean;
}

/** What a pane shows before its header has switched anything. */
export const NO_CHOICES: AgentsPaneChoices = { grouped: false };

interface AgentsChoicesState {
  choices: ReadonlyMap<string, AgentsPaneChoices>;
  update(paneId: string, patch: Partial<AgentsPaneChoices>): void;
  drop(paneId: string): void;
}

/*
 * The group switch is per pane and in memory only, so a new agents pane starts
 * ungrouped. The header and the body both read it here.
 */
export const useAgentsChoices = create<AgentsChoicesState>((set) => ({
  choices: new Map(),
  update: (paneId, patch) =>
    set((state) => {
      const next = new Map(state.choices);
      next.set(paneId, { ...(state.choices.get(paneId) ?? NO_CHOICES), ...patch });
      return { choices: next };
    }),
  drop: (paneId) =>
    set((state) => {
      const next = new Map(state.choices);
      next.delete(paneId);
      return { choices: next };
    }),
}));

interface AgentsScopeState {
  /** Keep only the agents whose pane is in the shell's workspace, or in the dock. */
  thisWorkspaceOnly: boolean;
  toggle(): void;
}

/*
 * One workspace switch for the whole package, in memory only: every agents pane's
 * header and the bar's dots read and flip the same value.
 */
export const useAgentsScope = create<AgentsScopeState>((set) => ({
  thisWorkspaceOnly: false,
  toggle: () => set((state) => ({ thisWorkspaceOnly: !state.thisWorkspaceOnly })),
}));
