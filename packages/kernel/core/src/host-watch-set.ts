import type { Host, HostWatch } from "./host.ts";

/** The most directories one set keeps watched; the rest are left out, in name order. */
const MAX_WATCHED_DIRS = 200;

export interface WatchTarget {
  readonly host: Host;
  readonly dir: string;
}

export interface WatchedChange {
  readonly host: Host;
  readonly dir: string;
  readonly name: string | null;
}

/** NOTE: Why one directory cannot be watched is about that directory, not about the host. */
const DIRECTORY_CODES = new Set(["ENOENT", "ENOTDIR", "EACCES", "EPERM"]);

function isAboutTheDirectory(error: unknown): boolean {
  const code =
    typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
  return typeof code === "string" && DIRECTORY_CODES.has(code);
}

interface OpenWatch {
  readonly host: Host;
  readonly dir: string;
  watch: HostWatch | null;
  ended: boolean;
}

const keyOf = (host: Host, dir: string): string => `${host.id}\u0000${dir}`;

// @unit core.host-watch-set Keep the directories a caller wants watched, on whichever hosts they are
// A caller says which directories it wants (a directory on a host, once however many panes
// show it); the set opens the new watches and closes the ones no longer wanted, so one host
// directory has one watch. A watch that ends by itself (the directory was removed, the
// connection to its host was lost) is forgotten, and the next `sync` opens it again if it is
// still wanted. Bursts of changes are reported as they come; coalescing is the caller's.
/** @public Used by the watchers of open files and of folder trees, in the kernel and in pane processes. */
export class HostWatchSet {
  private readonly open = new Map<string, OpenWatch>();
  private queue: Promise<unknown> = Promise.resolve();
  private disposed = false;

  constructor(private readonly onChange: (change: WatchedChange) => void) {}

  /**
   * Makes the watched directories exactly `targets` (past the limit, in name order, the
   * rest are not watched). Calls are served one after the other. Resolves with the failures
   * that are not about one directory, such as a host that cannot watch or cannot be reached; a
   * directory that is missing or not readable is not a failure, since the caller still shows
   * it and asks again.
   */
  sync(targets: readonly WatchTarget[]): Promise<Error[]> {
    const run = this.queue.then(() => this.apply(targets));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async apply(targets: readonly WatchTarget[]): Promise<Error[]> {
    const wanted = new Map<string, WatchTarget>();
    for (const target of targets) wanted.set(keyOf(target.host, target.dir), target);
    const keys = [...wanted.keys()].sort().slice(0, MAX_WATCHED_DIRS);
    const keep = new Set(keys);
    for (const [key, entry] of this.open) {
      if (keep.has(key)) continue;
      this.open.delete(key);
      await entry.watch?.close();
    }
    if (this.disposed) return [];
    const failures: Error[] = [];
    for (const key of keys) {
      const target = wanted.get(key);
      if (!target || this.open.has(key)) continue;
      const entry: OpenWatch = { host: target.host, dir: target.dir, watch: null, ended: false };
      try {
        entry.watch = await target.host.fs.watch(target.dir, {
          onChange: (name) => this.onChange({ host: target.host, dir: target.dir, name }),
          onEnd: () => {
            entry.ended = true;
            if (this.open.get(key) === entry) this.open.delete(key);
          },
        });
      } catch (error) {
        if (!isAboutTheDirectory(error)) {
          failures.push(error instanceof Error ? error : new Error(String(error)));
        }
        continue;
      }
      if (entry.ended) continue;
      this.open.set(key, entry);
    }
    return failures;
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    await this.queue;
    const entries = [...this.open.values()];
    this.open.clear();
    for (const entry of entries) await entry.watch?.close();
  }
}
