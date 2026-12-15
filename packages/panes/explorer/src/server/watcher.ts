import { type Host, HostWatchSet, relativeInside, type WatchTarget } from "@pane-ade/sdk";
import { resolve } from "pathe";
import type { ExplorerChangedEvent, ExplorerWatchService } from "../shared/contract/index.ts";

const DEBOUNCE_MS = 120;

type TimerHandle = ReturnType<typeof setTimeout>;

interface ExplorerWatcherTimers {
  setTimer(callback: () => void, ms: number): TimerHandle;
  clearTimer(handle: TimerHandle): void;
}

const REAL_TIMERS: ExplorerWatcherTimers = {
  setTimer: (callback, ms) => setTimeout(callback, ms),
  clearTimer: (handle) => clearTimeout(handle),
};

interface PaneWatch {
  workspaceId: string;
  hostId: string;
  root: string;
  dirs: readonly string[];
}

function resolveWatched(root: string, relativePath: string): string | null {
  const cleaned = relativePath.replaceAll("\\", "/");
  if (cleaned.startsWith("/")) return null;
  const parts = cleaned.split("/").filter((part) => part !== "" && part !== ".");
  if (parts.some((part) => part === "..")) return null;
  return resolve(root, ...parts);
}

/** NOTE: A directory on a host, as one string, so two hosts' same-named directories stay apart. */
const pendingKey = (hostId: string, dir: string): string => `${hostId}\u0000${dir}`;

export class ExplorerWatcher implements ExplorerWatchService {
  private readonly panes = new Map<string, PaneWatch>();
  private readonly watches: HostWatchSet;
  private readonly pending = new Map<string, { hostId: string; dir: string }>();
  private timer: TimerHandle | null = null;
  private readonly handlers = new Set<(event: ExplorerChangedEvent) => void>();
  private disposed = false;

  constructor(
    private readonly hostFor: (hostId: string) => Promise<Host>,
    private readonly timers: ExplorerWatcherTimers = REAL_TIMERS,
  ) {
    this.watches = new HostWatchSet(({ host, dir }) => this.markChanged(host.id, dir));
  }

  // @unit explorer.track-pane Update the watched directories of one tree pane
  // Rejects when a folder cannot be watched for a reason about its host (a host that cannot
  // watch, or cannot be reached), so the pane's request fails visibly; a folder that is merely
  // missing is retried on the next call.
  async setPane(
    paneId: string,
    workspaceId: string,
    hostId: string,
    root: string,
    paths: readonly string[],
  ): Promise<void> {
    this.panes.set(paneId, { workspaceId, hostId, root, dirs: paths });
    // @call explorer.sync-watchers Watch the union of shown folders
    const failure = await this.sync();
    if (failure) throw failure;
  }

  // @unit explorer.forget-pane Stop watching the directories of a closed pane
  async forgetPane(paneId: string): Promise<void> {
    if (!this.panes.delete(paneId)) return;
    // @call explorer.sync-watchers Drop the pane's folders
    await this.sync();
  }

  // @unit explorer.on-change Subscribe to debounced directory changes
  onChange(handler: (event: ExplorerChangedEvent) => void): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
      if (this.handlers.size === 0) this.pending.clear();
    };
  }

  // @unit explorer.sync-watchers Keep one watch per shown folder, on its host
  // Resolves with the first failure that is about a host and not about one folder.
  private async sync(): Promise<Error | null> {
    if (this.disposed) return null;
    const targets: WatchTarget[] = [];
    let failure: Error | null = null;
    for (const pane of [...this.panes.values()]) {
      let host: Host;
      try {
        host = await this.hostFor(pane.hostId);
      } catch (error) {
        failure ??= error instanceof Error ? error : new Error(String(error));
        continue;
      }
      for (const relativePath of pane.dirs) {
        const dir = resolveWatched(pane.root, relativePath);
        if (dir) targets.push({ host, dir });
      }
    }
    const failures = await this.watches.sync(targets);
    return failure ?? failures[0] ?? null;
  }

  // @unit explorer.mark-changed Queue a folder change and start the debounce
  private markChanged(hostId: string, dir: string): void {
    this.pending.set(pendingKey(hostId, dir), { hostId, dir });
    if (this.timer) return;
    // @call explorer.flush-changes Notify once the debounce ends
    this.timer = this.timers.setTimer(() => this.flush(), DEBOUNCE_MS);
    this.timer.unref?.();
  }

  // @unit explorer.flush-changes Group queued changes by tree (workspace and root) and notify subscribers
  // Panes of one workspace may start their trees at different folders, and a path is
  // relative to its tree's root, so each tree gets its own event.
  private flush(): void {
    this.timer = null;
    const pending = [...this.pending.values()];
    this.pending.clear();
    if (this.handlers.size === 0) return;
    const byTree = new Map<string, { workspaceId: string; root: string; paths: Set<string> }>();
    for (const pane of this.panes.values()) {
      for (const { hostId, dir } of pending) {
        if (hostId !== pane.hostId) continue;
        const relative = relativeInside(pane.root, dir);
        if (relative === undefined) continue;
        const key = `${pane.workspaceId}\u0000${pane.root}`;
        const tree = byTree.get(key) ?? {
          workspaceId: pane.workspaceId,
          root: pane.root,
          paths: new Set<string>(),
        };
        tree.paths.add(relative);
        byTree.set(key, tree);
      }
    }
    for (const { workspaceId, root, paths } of byTree.values()) {
      if (paths.size === 0) continue;
      const event = { workspaceId, root, paths: [...paths].sort() };
      for (const handler of this.handlers) handler(event);
    }
  }

  // @unit explorer.dispose-watcher Close every watcher and drop all state
  async dispose(): Promise<void> {
    this.disposed = true;
    if (this.timer) {
      this.timers.clearTimer(this.timer);
      this.timer = null;
    }
    await this.watches.dispose();
    this.panes.clear();
    this.pending.clear();
    this.handlers.clear();
  }
}
