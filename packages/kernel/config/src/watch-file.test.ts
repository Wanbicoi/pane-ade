import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { type FSWatcher, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { watchLiveFile } from "./watch-file.ts";

const DEBOUNCE_MS = 30;

type WatchFileDeps = NonNullable<Parameters<typeof watchLiveFile>[3]>;

interface FakeWatcher {
  path: string;
  listener: (event: string, filename: string | null) => void;
  closed: boolean;
}

/** Drives the watcher callbacks and debounce timer without real filesystem events. */
function fakeFs() {
  const watchers: FakeWatcher[] = [];
  let scheduled: (() => void) | null = null;
  let nextHandle = 1;
  const deps: WatchFileDeps = {
    watch: (path, _options, listener) => {
      const watcher = { path, listener, closed: false };
      watchers.push(watcher);
      return {
        close: () => {
          watcher.closed = true;
        },
        on: () => undefined,
      } as unknown as FSWatcher;
    },
    setTimer: (callback) => {
      scheduled = callback;
      return nextHandle++ as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer: () => {
      scheduled = null;
    },
  };
  return {
    deps,
    fire(path: string, filename: string | null): void {
      for (const watcher of watchers) {
        if (!watcher.closed && watcher.path === path) watcher.listener("change", filename);
      }
    },
    runTimer(): void {
      const callback = scheduled;
      scheduled = null;
      callback?.();
    },
    get hasTimer(): boolean {
      return scheduled !== null;
    },
  };
}

let dir: string;
let path: string;
let stop: (() => void) | null = null;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pane-ade-watch-file-"));
  path = join(dir, "pane-ade.json");
});

afterEach(() => {
  stop?.();
  stop = null;
  rmSync(dir, { recursive: true, force: true });
});

describe("watchLiveFile", () => {
  test("a file created after watching started is reported", () => {
    const fs = fakeFs();
    let changes = 0;
    stop = watchLiveFile(path, () => changes++, DEBOUNCE_MS, fs.deps);
    writeFileSync(path, "{}");
    fs.fire(dir, basename(path));
    fs.runTimer();
    expect(changes).toBe(1);
  });

  test("an edit to an existing file is reported", () => {
    writeFileSync(path, "{}");
    const fs = fakeFs();
    let changes = 0;
    stop = watchLiveFile(path, () => changes++, DEBOUNCE_MS, fs.deps);
    writeFileSync(path, '{"port":1}');
    fs.fire(path, null);
    fs.runTimer();
    expect(changes).toBe(1);
  });

  test("an atomic save (write a temp file, rename over it) is reported", () => {
    writeFileSync(path, "{}");
    const fs = fakeFs();
    let changes = 0;
    stop = watchLiveFile(path, () => changes++, DEBOUNCE_MS, fs.deps);
    writeFileSync(`${path}.tmp`, '{"port":22222}');
    renameSync(`${path}.tmp`, path);
    fs.fire(dir, basename(path));
    fs.runTimer();
    expect(changes).toBe(1);
  });

  test("a save burst collapses into one callback", () => {
    writeFileSync(path, "{}");
    const fs = fakeFs();
    let changes = 0;
    stop = watchLiveFile(path, () => changes++, DEBOUNCE_MS, fs.deps);
    for (let i = 1; i <= 5; i++) writeFileSync(path, `{"n":${"1".repeat(i)}}`);
    for (let i = 0; i < 5; i++) fs.fire(dir, basename(path));
    fs.runTimer();
    expect(changes).toBe(1);
  });

  test("a deleted file is reported", () => {
    writeFileSync(path, "{}");
    const fs = fakeFs();
    let changes = 0;
    stop = watchLiveFile(path, () => changes++, DEBOUNCE_MS, fs.deps);
    rmSync(path);
    fs.fire(dir, basename(path));
    fs.runTimer();
    expect(changes).toBe(1);
  });

  test("changes to a sibling file are ignored", () => {
    writeFileSync(path, "{}");
    const fs = fakeFs();
    let changes = 0;
    stop = watchLiveFile(path, () => changes++, DEBOUNCE_MS, fs.deps);
    fs.fire(dir, "other.json");
    expect(fs.hasTimer).toBe(false);
    expect(changes).toBe(0);
  });

  test("nothing is reported after stopping", () => {
    writeFileSync(path, "{}");
    const fs = fakeFs();
    let changes = 0;
    const stopWatching = watchLiveFile(path, () => changes++, DEBOUNCE_MS, fs.deps);
    stopWatching();
    fs.fire(dir, basename(path));
    expect(fs.hasTimer).toBe(false);
    expect(changes).toBe(0);
  });
});
