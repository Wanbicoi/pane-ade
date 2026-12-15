import { describe, expect, test } from "bun:test";
import type { Host, HostWatchOptions } from "@pane-ade/core";
import { createLocalHost } from "@pane-ade/core/local-host";
import { type FileChangedEvent, FileWatcher } from "./file-watch.ts";

interface Recorded {
  dir: string;
  options: HostWatchOptions;
  closed: boolean;
}

/** A host that records the watches asked of it; `home` is what a leading `~` means there. */
function fakeHost(id: string, home: string): { host: Host; watches: Recorded[] } {
  const watches: Recorded[] = [];
  const base = createLocalHost();
  const host: Host = {
    ...base,
    id,
    home,
    fs: {
      ...base.fs,
      watch: async (dir, options) => {
        const watch = { dir, options, closed: false };
        watches.push(watch);
        return {
          close: () => {
            watch.closed = true;
          },
        };
      },
    },
  };
  return { host, watches };
}

interface Harness {
  watcher: FileWatcher;
  events: FileChangedEvent[];
  here: ReturnType<typeof fakeHost>;
  far: ReturnType<typeof fakeHost>;
  fire(host: ReturnType<typeof fakeHost>, dir: string, name: string | null): void;
  flush(): void;
  open(host: ReturnType<typeof fakeHost>): string[];
}

function harness(): Harness {
  const here = fakeHost("local", "/home/me");
  const far = fakeHost("far", "/home/troy");
  let timer: (() => void) | null = null;
  const watcher = new FileWatcher(
    async (workspaceId) => {
      if (workspaceId === "w-far") return far.host;
      if (workspaceId === "w-here") return here.host;
      throw new Error(`unknown workspace: ${workspaceId}`);
    },
    {
      setTimer(callback) {
        timer = callback;
        return {} as ReturnType<typeof setTimeout>;
      },
      clearTimer() {
        timer = null;
      },
    },
  );
  const events: FileChangedEvent[] = [];
  watcher.onChange((event) => events.push(event));
  return {
    watcher,
    events,
    here,
    far,
    fire: (host, dir, name) =>
      host.watches.find((watch) => watch.dir === dir && !watch.closed)?.options.onChange(name),
    flush: () => timer?.(),
    open: (host) => host.watches.filter((watch) => !watch.closed).map((watch) => watch.dir),
  };
}

describe("FileWatcher", () => {
  test("reports only the shown file, spelled as the pane named it", async () => {
    const h = harness();
    await h.watcher.setPane("p1", "w-here", ["/tmp/a/one.md"]);
    h.fire(h.here, "/tmp/a", "other.md");
    h.flush();
    expect(h.events).toEqual([]);
    h.fire(h.here, "/tmp/a", "one.md");
    h.fire(h.here, "/tmp/a", "one.md");
    h.flush();
    expect(h.events).toEqual([{ workspaceId: "w-here", paths: ["/tmp/a/one.md"] }]);
  });

  test("watches on the host the workspace runs on, and `~` is that host's home", async () => {
    const h = harness();
    await h.watcher.setPane("p1", "w-far", ["~/notes/one.md"]);
    expect(h.open(h.far)).toEqual(["/home/troy/notes"]);
    expect(h.open(h.here)).toEqual([]);
    h.fire(h.far, "/home/troy/notes", "one.md");
    h.flush();
    expect(h.events).toEqual([{ workspaceId: "w-far", paths: ["~/notes/one.md"] }]);
  });

  test("a change on one host is not a change of the same path on another", async () => {
    const h = harness();
    await h.watcher.setPane("p1", "w-here", ["/tmp/a/one.md"]);
    await h.watcher.setPane("p2", "w-far", ["/tmp/a/one.md"]);
    h.fire(h.far, "/tmp/a", "one.md");
    h.flush();
    expect(h.events).toEqual([{ workspaceId: "w-far", paths: ["/tmp/a/one.md"] }]);
  });

  test("one watch per parent folder, closed when no pane needs it", async () => {
    const h = harness();
    await h.watcher.setPane("p1", "w-here", ["/tmp/a/one.md"]);
    await h.watcher.setPane("p2", "w-here", ["/tmp/a/two.md"]);
    expect(h.open(h.here)).toEqual(["/tmp/a"]);
    await h.watcher.forgetPane("p1");
    expect(h.open(h.here)).toEqual(["/tmp/a"]);
    await h.watcher.forgetPane("p2");
    expect(h.open(h.here)).toEqual([]);
  });

  test("a missing filename counts every file in the folder", async () => {
    const h = harness();
    await h.watcher.setPane("p1", "w-here", ["/tmp/a/one.md", "/tmp/b/x.md"]);
    h.fire(h.here, "/tmp/a", null);
    h.flush();
    expect(h.events).toEqual([{ workspaceId: "w-here", paths: ["/tmp/a/one.md"] }]);
  });

  test("a workspace whose host cannot be reached fails the request, and the other panes still watch", async () => {
    const h = harness();
    await h.watcher.setPane("p1", "w-here", ["/tmp/a/one.md"]);
    await expect(h.watcher.setPane("p2", "w-gone", ["/tmp/b/x.md"])).rejects.toThrow(
      "unknown workspace: w-gone",
    );
    expect(h.open(h.here)).toEqual(["/tmp/a"]);
  });

  test("a host that cannot watch fails the request instead of watching nothing", async () => {
    const h = harness();
    h.far.host.fs.watch = async () => {
      throw new Error("this host cannot watch");
    };
    await expect(h.watcher.setPane("p1", "w-far", ["/tmp/a/one.md"])).rejects.toThrow(
      "this host cannot watch",
    );
  });

  test("a folder that is not there is not a failure: the next report retries it", async () => {
    const h = harness();
    let missing = true;
    const watch = h.here.host.fs.watch;
    h.here.host.fs.watch = async (dir, options) => {
      if (missing) throw Object.assign(new Error("no such directory"), { code: "ENOENT" });
      return watch(dir, options);
    };
    await h.watcher.setPane("p1", "w-here", ["/tmp/a/one.md"]);
    expect(h.open(h.here)).toEqual([]);
    missing = false;
    await h.watcher.setPane("p1", "w-here", ["/tmp/a/one.md"]);
    expect(h.open(h.here)).toEqual(["/tmp/a"]);
  });

  test("a watch that ends by itself is opened again by the next report", async () => {
    const h = harness();
    await h.watcher.setPane("p1", "w-far", ["/tmp/a/one.md"]);
    const ended = h.far.watches[0];
    // NOTE: A watch that ends by itself is already closed on its host.
    if (ended) ended.closed = true;
    ended?.options.onEnd?.(new Error("connection lost"));
    await h.watcher.setPane("p1", "w-far", ["/tmp/a/one.md"]);
    expect(h.far.watches).toHaveLength(2);
    expect(h.open(h.far)).toEqual(["/tmp/a"]);
  });

  test("dispose closes the watches", async () => {
    const h = harness();
    await h.watcher.setPane("p1", "w-here", ["/tmp/a/one.md"]);
    await h.watcher.dispose();
    expect(h.open(h.here)).toEqual([]);
  });
});
