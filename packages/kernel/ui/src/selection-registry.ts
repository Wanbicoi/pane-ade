import type { PaneSelection } from "@pane-ade/core";
import type { SelectionReader } from "@pane-ade/sdk/client";

/**
 * The selection readers of one client runtime's mounted pane views, and who hears about
 * them. Each runtime owns one (`ClientRuntime.selection`), so two runtimes, or two tests,
 * never share a reader.
 */
export interface SelectionRegistry {
  /** Register a pane view's reader; returns the unregister. A later reader replaces an earlier one. */
  register(paneId: string, read: SelectionReader): () => void;
  /** What the pane's own reader reports, or undefined when it has none or nothing is selected. */
  read(paneId: string): PaneSelection | undefined;
  /** Tell the listeners a pane's own selection changed. */
  changed(paneId: string): void;
  /** Hear when a pane's own reader says its selection changed; returns the unsubscribe. */
  onChange(listener: (paneId: string) => void): () => void;
  /** Ask the toolbar to collect the selection for a selection action run without one. */
  request(commandId: string): void;
  /** Hear those requests; returns the unsubscribe. */
  onRequest(listener: (commandId: string) => void): () => void;
}

// @unit ui.create-selection-registry Keep a runtime's selection readers and their listeners
export function createSelectionRegistry(): SelectionRegistry {
  const readers = new Map<string, SelectionReader>();
  const changeListeners = new Set<(paneId: string) => void>();
  const requestListeners = new Set<(commandId: string) => void>();
  return {
    register(paneId, read) {
      readers.set(paneId, read);
      return () => {
        if (readers.get(paneId) === read) readers.delete(paneId);
      };
    },
    read: (paneId) => readers.get(paneId)?.(),
    changed(paneId) {
      for (const listener of changeListeners) listener(paneId);
    },
    onChange(listener) {
      changeListeners.add(listener);
      return () => changeListeners.delete(listener);
    },
    request(commandId) {
      for (const listener of requestListeners) listener(commandId);
    },
    onRequest(listener) {
      requestListeners.add(listener);
      return () => requestListeners.delete(listener);
    },
  };
}
