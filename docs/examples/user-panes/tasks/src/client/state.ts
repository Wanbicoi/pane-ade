import { useSyncExternalStore } from "react";
import type { TaskRun, TaskSourceResult } from "../shared/index.ts";

interface TasksState {
  /** The workspace `runs` and `available` describe; undefined before the first load. */
  workspaceId: string | undefined;
  runs: TaskRun[];
  available: TaskSourceResult[];
  error: string | undefined;
  setRuns: (workspaceId: string, runs: TaskRun[]) => void;
  setAvailable: (workspaceId: string, available: TaskSourceResult[]) => void;
  setError: (error: string | undefined) => void;
}

// A small store: the state is one object, replaced on every write, and listeners are told.
let state: TasksState;
const listeners = new Set<() => void>();

function write(patch: (current: TasksState) => Partial<TasksState>): void {
  state = { ...state, ...patch(state) };
  for (const listen of listeners) listen();
}

state = {
  workspaceId: undefined,
  runs: [],
  available: [],
  error: undefined,
  setRuns: (workspaceId, runs) =>
    write((current) => ({
      workspaceId,
      runs,
      error: undefined,
      available: current.workspaceId === workspaceId ? current.available : [],
    })),
  setAvailable: (workspaceId, available) =>
    write((current) => ({
      workspaceId,
      available,
      runs: current.workspaceId === workspaceId ? current.runs : [],
    })),
  setError: (error) => write(() => ({ error })),
};

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Read the tasks state in a component, with a selector so it renders only what it reads. */
export function useTasksState<T>(select: (current: TasksState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state));
}

/** Read the tasks state outside a component (a search provider, a handler). */
useTasksState.getState = (): TasksState => state;
