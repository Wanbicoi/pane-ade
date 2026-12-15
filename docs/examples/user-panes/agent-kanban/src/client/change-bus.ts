// The server pushes `agent-kanban.changed` after every write and every agent report. The pane's
// `activate` forwards each push here, and every mounted board subscribes to refetch.
const listeners = new Set<() => void>();

/** Run `listener` on every change push; the returned function unsubscribes. */
export function subscribeChanges(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Tell every subscribed board to refetch. */
export function notifyChanges(): void {
  for (const listener of listeners) listener();
}
