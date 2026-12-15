import { posix } from "node:path";
import { expandHome, type Host, HostWatchSet, type WatchTarget } from "@pane-ade/core";

const DEBOUNCE_MS = 120;

type TimerHandle = ReturnType<typeof setTimeout>;

/** NOTE: The timer seams, injectable so tests never wait on real time. */
interface FileWatcherTimers {
  setTimer(callback: () => void, ms: number): TimerHandle;
  clearTimer(handle: TimerHandle): void;
}

const REAL_TIMERS: FileWatcherTimers = {
  setTimer: (callback, ms) => setTimeout(callback, ms),
  clearTimer: (handle) => clearTimeout(handle),
};

/**
 * The paths that changed in one workspace, spelled the way the pane that asked named them.
 * @public Typed by the tests and by consumers of the watcher.
 */
export interface FileChangedEvent {
  workspaceId: string;
  paths: string[];
}

interface PaneFiles {
  workspaceId: string;
  paths: readonly string[];
  /** The host the workspace runs on, once found; null while it is not reachable. */
  host: Host | null;
}

/** NOTE: A path on a host, as one string, so two hosts' same-named paths stay apart. */
const pendingKey = (hostId: string, path: string): string => `${hostId}\u0000${path}`;

/** A file as the host spells it: `~` is that host's home, and the path is made absolute. */
const absoluteOn = (host: Host, path: string): string => posix.resolve(expandHome(path, host.home));

// @unit workspace.file-watcher Watch the files panes show and report when they change on disk
// A pane names the files it shows, in a workspace. The watcher watches their parent
// directories on the host that workspace runs on (a tool that saves by renaming replaces
// the inode, which a watch on the file itself would lose), keeps one watch per directory,
// ignores sibling files, and coalesces bursts into one event per workspace. Paths may be
// absolute or `~`-relative: a workspace is not a boundary for files, and a `~` is the
// home of the workspace's host.
export class FileWatcher {
  private readonly panes = new Map<string, PaneFiles>();
  private readonly watches: HostWatchSet;
  private readonly pending = new Set<string>();
  private timer: TimerHandle | undefined;
  private readonly handlers = new Set<(event: FileChangedEvent) => void>();
  private disposed = false;

  constructor(
    private readonly hostOf: (workspaceId: string) => Promise<Host>,
    private readonly timers: FileWatcherTimers = REAL_TIMERS,
  ) {
    // @call workspace.mark-file-changed Queue a change for the debounce
    this.watches = new HostWatchSet(({ host, dir, name }) => this.markChanged(host.id, dir, name));
  }

  // @unit workspace.watch-files Replace the files one pane shows
  // Rejects when a folder cannot be watched for a reason about its host (the host cannot
  // watch, or cannot be reached), so the pane's request fails visibly; a folder that is
  // merely missing is retried on the next report.
  async setPane(paneId: string, workspaceId: string, paths: readonly string[]): Promise<void> {
    if (paths.length === 0) this.panes.delete(paneId);
    else this.panes.set(paneId, { workspaceId, paths, host: null });
    // @call workspace.sync-file-watchers Keep one watch per parent folder
    const failure = await this.sync();
    if (failure) throw failure;
  }

  // @unit workspace.forget-file-pane Stop watching the files of a closed pane
  async forgetPane(paneId: string): Promise<void> {
    if (!this.panes.delete(paneId)) return;
    // @call workspace.sync-file-watchers Drop the pane's folders
    await this.sync();
  }

  // @unit workspace.on-file-change Subscribe to debounced file changes
  onChange(handler: (event: FileChangedEvent) => void): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
      if (this.handlers.size === 0) this.pending.clear();
    };
  }

  // @unit workspace.sync-file-watchers Keep one watch per parent folder of a shown file, on its host
  // Resolves with the first failure that is about a host and not about one folder.
  private async sync(): Promise<Error | null> {
    if (this.disposed) return null;
    const targets: WatchTarget[] = [];
    let failure: Error | null = null;
    for (const pane of [...this.panes.values()]) {
      try {
        pane.host = await this.hostOf(pane.workspaceId);
      } catch (error) {
        pane.host = null;
        failure ??= error instanceof Error ? error : new Error(String(error));
        continue;
      }
      for (const path of pane.paths) {
        targets.push({ host: pane.host, dir: posix.dirname(absoluteOn(pane.host, path)) });
      }
    }
    const failures = await this.watches.sync(targets);
    return failure ?? failures[0] ?? null;
  }

  // @unit workspace.mark-file-changed Queue a changed file and start the debounce
  // A null name (some platforms omit it) counts every file in the folder.
  private markChanged(hostId: string, dir: string, name: string | null): void {
    this.pending.add(pendingKey(hostId, name === null ? `${dir}/` : posix.resolve(dir, name)));
    if (this.timer) return;
    // @call workspace.flush-file-changes Notify once the debounce ends
    this.timer = this.timers.setTimer(() => this.flush(), DEBOUNCE_MS);
    this.timer.unref?.();
  }

  // @unit workspace.flush-file-changes Report the shown files that changed
  private flush(): void {
    this.timer = undefined;
    const pending = new Set(this.pending);
    this.pending.clear();
    if (this.handlers.size === 0) return;
    const byWorkspace = new Map<string, Set<string>>();
    for (const pane of this.panes.values()) {
      const host = pane.host;
      if (!host) continue;
      for (const path of pane.paths) {
        const file = absoluteOn(host, path);
        const hit =
          pending.has(pendingKey(host.id, file)) ||
          pending.has(pendingKey(host.id, `${posix.dirname(file)}/`));
        if (!hit) continue;
        const changed = byWorkspace.get(pane.workspaceId) ?? new Set<string>();
        changed.add(path);
        byWorkspace.set(pane.workspaceId, changed);
      }
    }
    for (const [workspaceId, paths] of byWorkspace) {
      const event = { workspaceId, paths: [...paths].sort() };
      for (const handler of this.handlers) handler(event);
    }
  }

  // @unit workspace.dispose-file-watcher Close every watcher and drop all state
  async dispose(): Promise<void> {
    this.disposed = true;
    if (this.timer) {
      this.timers.clearTimer(this.timer);
      this.timer = undefined;
    }
    await this.watches.dispose();
    this.panes.clear();
    this.pending.clear();
    this.handlers.clear();
  }
}
