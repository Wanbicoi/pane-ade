import { existsSync, type FSWatcher, statSync, watch } from "node:fs";
import { basename, dirname } from "node:path";

type TimerHandle = ReturnType<typeof setTimeout>;

/** The filesystem and timer seams, injectable so tests never wait on real events. */
interface WatchFileDeps {
  watch(
    path: string,
    options: { persistent: boolean },
    listener: (event: string, filename: string | null) => void,
  ): FSWatcher;
  setTimer(callback: () => void, ms: number): TimerHandle;
  clearTimer(handle: TimerHandle): void;
}

const REAL_DEPS: WatchFileDeps = {
  watch: (path, options, listener) =>
    watch(path, options, (event, filename) =>
      listener(event, typeof filename === "string" ? filename : null),
    ),
  setTimer: (callback, ms) => setTimeout(callback, ms),
  clearTimer: (handle) => clearTimeout(handle),
};

interface FileSignature {
  exists: boolean;
  size: number;
  mtimeMs: number;
}

function signature(path: string): FileSignature {
  try {
    if (!existsSync(path)) return { exists: false, size: -1, mtimeMs: -1 };
    const stat = statSync(path);
    if (!stat.isFile()) return { exists: false, size: -1, mtimeMs: -1 };
    return { exists: true, size: stat.size, mtimeMs: stat.mtimeMs };
  } catch {
    return { exists: false, size: -1, mtimeMs: -1 };
  }
}

function sameSignature(a: FileSignature, b: FileSignature): boolean {
  return a.exists === b.exists && a.size === b.size && a.mtimeMs === b.mtimeMs;
}

// @unit config.watch-live-file Watch a file for live reload, including create and replace
// Watches the file itself when it exists and always watches the
// parent directory for create, delete, and atomic-save replace events.
// Events are debounced and compared by stat signature so editor save
// bursts collapse into a single callback.
export function watchLiveFile(
  path: string,
  onChange: () => void,
  debounceMs = 80,
  deps: WatchFileDeps = REAL_DEPS,
): () => void {
  let stopped = false;
  let timer: TimerHandle | null = null;
  let last = signature(path);
  let fileWatcher: FSWatcher | null = null;

  const check = (): void => {
    timer = null;
    if (stopped) return;
    const next = signature(path);
    if (sameSignature(last, next)) return;
    last = next;
    armFileWatcher();
    onChange();
  };

  const schedule = (): void => {
    if (stopped) return;
    if (timer) deps.clearTimer(timer);
    timer = deps.setTimer(check, debounceMs);
  };

  function armFileWatcher(): void {
    if (stopped) return;
    if (fileWatcher) return;
    try {
      if (!existsSync(path)) return;
      fileWatcher = deps.watch(path, { persistent: false }, () => schedule());
      fileWatcher.on("error", () => {
        fileWatcher?.close();
        fileWatcher = null;
      });
    } catch {
      fileWatcher = null;
    }
  }

  armFileWatcher();

  let dirWatcher: FSWatcher | null = null;
  try {
    const dir = dirname(path);
    const base = basename(path);
    dirWatcher = deps.watch(dir, { persistent: false }, (_event, filename) => {
      if (typeof filename === "string" && filename !== base) return;
      armFileWatcher();
      schedule();
    });
    dirWatcher.on("error", () => {
      dirWatcher?.close();
      dirWatcher = null;
    });
  } catch {
    dirWatcher = null;
  }

  return () => {
    stopped = true;
    if (timer) deps.clearTimer(timer);
    fileWatcher?.close();
    fileWatcher = null;
    dirWatcher?.close();
    dirWatcher = null;
  };
}
