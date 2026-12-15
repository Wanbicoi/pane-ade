import { create } from "zustand";

type TermState = "starting" | "running" | "exited";

interface SessionState {
  paneId: string;
  running: boolean;
}

interface TerminalStateStore {
  states: Record<string, TermState>;
  /** The title each terminal's shell last set, by pane id. */
  titles: Record<string, string>;
  set: (paneId: string, state: TermState) => void;
  setTitle: (paneId: string, title: string) => void;
  syncSnapshot: (sessions: readonly SessionState[]) => void;
  prune: (panes: readonly { id: string; type: string }[]) => void;
}

export const useTerminalState = create<TerminalStateStore>((set) => ({
  states: {},
  titles: {},

  set: (paneId, state) => set((current) => ({ states: { ...current.states, [paneId]: state } })),

  setTitle: (paneId, title) =>
    set((current) => ({ titles: { ...current.titles, [paneId]: title } })),

  syncSnapshot: (sessions) =>
    set({
      states: Object.fromEntries(
        sessions.map(({ paneId, running }) => [paneId, running ? "running" : "exited"]),
      ),
    }),

  prune: (panes) =>
    set((current) => {
      const ids = new Set(panes.filter((pane) => pane.type === "terminal").map((pane) => pane.id));
      return {
        states: Object.fromEntries(
          Object.entries(current.states).filter(([paneId]) => ids.has(paneId)),
        ),
        titles: Object.fromEntries(
          Object.entries(current.titles).filter(([paneId]) => ids.has(paneId)),
        ),
      };
    }),
}));

// @unit terminal.set-state Record one terminal pane's state in the client store
export function setTermState(paneId: string, state: TermState): void {
  useTerminalState.getState().set(paneId, state);
}

// @unit terminal.set-title Record the title a terminal's shell set, for its pane header
export function setTermTitle(paneId: string, title: string): void {
  useTerminalState.getState().setTitle(paneId, title);
}

// @unit terminal.sync-states Replace the client store with the server's session snapshot
export function syncTerminalStates(sessions: readonly SessionState[]): void {
  useTerminalState.getState().syncSnapshot(sessions);
}

// @unit terminal.prune-states Drop states of terminal panes that no longer exist
export function pruneTerminalStates(panes: readonly { id: string; type: string }[]): void {
  useTerminalState.getState().prune(panes);
}
