import { create } from "zustand";
import type {
  AcpCommand,
  AcpConfigOption,
  AcpEntry,
  AcpImage,
  AcpModes,
  AcpSnapshot,
  AcpStatus,
  AcpSubagent,
  AcpSubagentSnapshot,
  AcpUsage,
} from "../shared/index.ts";
import type { Mention } from "./mention.ts";

export interface AcpPaneState {
  status: AcpStatus | null;
  entries: AcpEntry[];
  commands: AcpCommand[];
  modes: AcpModes | null;
  configOptions: AcpConfigOption[];
  usage: AcpUsage | null;
  error: string | null;
}

export interface AcpDraft {
  text: string;
  mentions: Mention[];
  images: AcpImage[];
}

export const EMPTY_DRAFT: AcpDraft = { text: "", mentions: [], images: [] };

interface AcpState {
  panes: Record<string, AcpPaneState>;
  drafts: Record<string, AcpDraft>;
  /** The subagents each chat's agent announced, by chat pane id. */
  subagents: Record<string, AcpSubagent[]>;
  /** The transcript of each subagent, by chat pane id and then by the subagent's session id. */
  subagentEntries: Record<string, Record<string, AcpEntry[]>>;
  setDraft(paneId: string, draft: AcpDraft): void;
  setSnapshot(paneId: string, snapshot: AcpSnapshot): void;
  upsertEntry(paneId: string, entry: AcpEntry): void;
  setSubagents(paneId: string, subagents: AcpSubagent[]): void;
  upsertSubagentEntry(paneId: string, sessionId: string, entry: AcpEntry): void;
  /** Keep one subagent read on its own: its record, and its transcript merged with the pushes held meanwhile. */
  setSubagentSnapshot(paneId: string, snapshot: AcpSubagentSnapshot): void;
  setStatus(paneId: string, status: AcpStatus): void;
  setCommands(paneId: string, commands: AcpCommand[]): void;
  setModes(paneId: string, modes: AcpModes | null): void;
  setConfigOptions(paneId: string, configOptions: AcpConfigOption[]): void;
  setUsage(paneId: string, usage: AcpUsage | null): void;
  setEntries(paneId: string, entries: AcpEntry[]): void;
  beginRestart(paneId: string): void;
  setError(paneId: string, error: string | null): void;
  forget(paneId: string): void;
}

const EMPTY: AcpPaneState = {
  status: null,
  entries: [],
  commands: [],
  modes: null,
  configOptions: [],
  usage: null,
  error: null,
};

// A snapshot is a round trip, and the pushes that arrive during it are on this side already. Those
// pushes come after the snapshot on the same channel, so the held version of an entry is the newer
// one; an entry only the snapshot has is added, and an entry only held stays.
function mergeEntries(read: readonly AcpEntry[], held: readonly AcpEntry[]): AcpEntry[] {
  if (held.length === 0) return [...read];
  const heldById = new Map(held.map((entry) => [entry.id, entry]));
  const readIds = new Set(read.map((entry) => entry.id));
  return [
    ...read.map((entry) => heldById.get(entry.id) ?? entry),
    ...held.filter((entry) => !readIds.has(entry.id)),
  ];
}

function withEntry(entries: readonly AcpEntry[], entry: AcpEntry): AcpEntry[] {
  // NOTE: A streaming reply updates the last entry, so look from the end.
  const at = entries.findLastIndex((existing) => existing.id === entry.id);
  if (at === -1) return [...entries, entry];
  return entries.map((existing, index) => (index === at ? entry : existing));
}

export const useAcpState = create<AcpState>((set) => {
  const update = (paneId: string, change: (pane: AcpPaneState) => Partial<AcpPaneState>): void =>
    set((state) => {
      const pane = state.panes[paneId] ?? EMPTY;
      return { panes: { ...state.panes, [paneId]: { ...pane, ...change(pane) } } };
    });
  // The subagents are kept beside the panes, not in them: a viewer pane reads its chat's subagent
  // without the chat's own state, and a chat's pane state keeps its shape.
  const setSubagents = (paneId: string, subagents: AcpSubagent[]): void =>
    set((state) => {
      const { [paneId]: _gone, ...restEntries } = state.subagentEntries;
      const kept = subagents.length === 0 ? restEntries : state.subagentEntries;
      return {
        subagents: { ...state.subagents, [paneId]: subagents },
        subagentEntries: kept,
      };
    });
  return {
    panes: {},
    drafts: {},
    subagents: {},
    subagentEntries: {},
    setDraft: (paneId, draft) =>
      set((state) => {
        const { [paneId]: _old, ...rest } = state.drafts;
        const empty = draft.text === "" && draft.images.length === 0;
        return { drafts: empty ? rest : { ...rest, [paneId]: draft } };
      }),
    setSnapshot: (paneId, snapshot) => {
      update(paneId, () => ({
        status: snapshot.status,
        entries: snapshot.entries,
        commands: snapshot.commands,
        modes: snapshot.modes,
        configOptions: snapshot.configOptions,
        usage: snapshot.usage,
        error: null,
      }));
      setSubagents(paneId, snapshot.subagents);
    },
    upsertEntry: (paneId, entry) =>
      update(paneId, (pane) => ({ entries: withEntry(pane.entries, entry) })),
    setSubagents,
    upsertSubagentEntry: (paneId, sessionId, entry) =>
      set((state) => {
        const transcripts = state.subagentEntries[paneId] ?? {};
        const entries = withEntry(transcripts[sessionId] ?? [], entry);
        return {
          subagentEntries: {
            ...state.subagentEntries,
            [paneId]: { ...transcripts, [sessionId]: entries },
          },
        };
      }),
    setSubagentSnapshot: (paneId, snapshot) => {
      const { subagent, entries } = snapshot;
      set((state) => {
        // The record keeps the agent's announced order: an update replaces its place, a new one joins the end.
        const listed = state.subagents[paneId] ?? [];
        const known = listed.some((one) => one.sessionId === subagent.sessionId);
        const next = known
          ? listed.map((one) => (one.sessionId === subagent.sessionId ? subagent : one))
          : [...listed, subagent];
        const held = state.subagentEntries[paneId]?.[subagent.sessionId] ?? [];
        return {
          subagents: { ...state.subagents, [paneId]: next },
          subagentEntries: {
            ...state.subagentEntries,
            [paneId]: {
              ...state.subagentEntries[paneId],
              [subagent.sessionId]: mergeEntries(entries, held),
            },
          },
        };
      });
    },
    setStatus: (paneId, status) => update(paneId, () => ({ status, error: null })),
    setCommands: (paneId, commands) => update(paneId, () => ({ commands })),
    setModes: (paneId, modes) => update(paneId, () => ({ modes })),
    setConfigOptions: (paneId, configOptions) => update(paneId, () => ({ configOptions })),
    setUsage: (paneId, usage) => update(paneId, () => ({ usage })),
    setEntries: (paneId, entries) => update(paneId, () => ({ entries })),
    beginRestart: (paneId) =>
      update(paneId, () => ({
        entries: [],
        commands: [],
        modes: null,
        configOptions: [],
        usage: null,
        error: null,
        status: { state: "starting", resumed: false },
      })),
    setError: (paneId, error) => update(paneId, () => ({ error })),
    forget: (paneId) =>
      set((state) => {
        const { [paneId]: _gone, ...rest } = state.panes;
        const { [paneId]: _draft, ...drafts } = state.drafts;
        const { [paneId]: _subagents, ...subagents } = state.subagents;
        const { [paneId]: _transcripts, ...subagentEntries } = state.subagentEntries;
        return { panes: rest, drafts, subagents, subagentEntries };
      }),
  };
});
