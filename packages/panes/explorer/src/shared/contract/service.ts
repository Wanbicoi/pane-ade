import type { ExplorerChangedEvent } from "./wire.ts";

/** What the explorer offers: watching the directories its tree panes have expanded. */
export interface ExplorerWatchService {
  /**
   * Replace the set of directories one tree pane watches, on the host its workspace runs on.
   * Rejects when that host cannot watch or cannot be reached.
   */
  setPane(
    paneId: string,
    workspaceId: string,
    hostId: string,
    root: string,
    paths: readonly string[],
  ): void | Promise<void>;
  forgetPane(paneId: string): void | Promise<void>;
  /** Changes are coalesced; each event names the directories to refetch. */
  onChange(handler: (event: ExplorerChangedEvent) => void): () => void;
}
