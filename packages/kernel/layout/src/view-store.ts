/** NOTE: Plain JSON: all a view state can be, since it travels over the socket. */
type ViewJson = string | number | boolean | null | ViewJson[] | { [key: string]: ViewJson };

/**
 * One pane's view state as held and relayed: opaque to the kernel, defined by the pane that writes it.
 * @public Exercised by the tests.
 */
export interface PaneViewEntry {
  paneId: string;
  view: ViewJson;
  /** When a restore wrote this state, so the pane can flash its target. */
  restoredAt?: number;
}

function sameEntry(a: PaneViewEntry, b: PaneViewEntry): boolean {
  return a.restoredAt === b.restoredAt && JSON.stringify(a.view) === JSON.stringify(b.view);
}

// @unit layout.view-store Hold each pane's view state in memory and report changes
// A pane's view state (cursor, scroll anchor, focused row) is live, not intent: it
// never touches the panes or layout tables and bumps no revision. A write that
// changes nothing is dropped, so a pane that reports the same position twice sends
// one push. A closed pane's entry is forgotten.
export class ViewStore {
  private readonly entries = new Map<string, PaneViewEntry>();
  private readonly handlers = new Set<(entry: PaneViewEntry) => void>();

  // @unit layout.view-set Store a pane's view state and notify when it changed
  set(entry: PaneViewEntry): void {
    const previous = this.entries.get(entry.paneId);
    if (previous && sameEntry(previous, entry)) return;
    this.entries.set(entry.paneId, entry);
    for (const handler of this.handlers) handler(entry);
  }

  // @unit layout.view-forget Forget the view state of a closed pane
  forgetPane(paneId: string): void {
    this.entries.delete(paneId);
  }

  // @unit layout.view-all List every pane's view state, for a client that just connected
  all(): PaneViewEntry[] {
    return [...this.entries.values()];
  }

  // @unit layout.view-on-change Subscribe to view state changes
  onChange(handler: (entry: PaneViewEntry) => void): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }
}
