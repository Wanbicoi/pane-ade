/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { Host, HostWatchOptions } from "@pane-ade/sdk";
import { createLocalHost } from "@pane-ade/sdk/server";
import { ExplorerWatcher } from "./watcher.ts";

interface FakeWatch {
  dir: string;
  options: HostWatchOptions;
  closed: boolean;
}

/** A host that records the watches asked of it, and lets a test deliver changes by hand. */
function fakeHost(id: string): { host: Host; watches: FakeWatch[] } {
  const watches: FakeWatch[] = [];
  const base = createLocalHost();
  const host: Host = {
    ...base,
    id,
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

function fakeTimers() {
  let scheduled: (() => void) | null = null;
  return {
    timers: {
      setTimer: (callback: () => void) => {
        scheduled = callback;
        return 0 as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimer: () => {
        scheduled = null;
      },
    },
    run(): void {
      const callback = scheduled;
      scheduled = null;
      callback?.();
    },
    get pending(): boolean {
      return scheduled !== null;
    },
  };
}

const open = (watches: FakeWatch[]): string[] =>
  watches.filter((watch) => !watch.closed).map((watch) => watch.dir);

describe("ExplorerWatcher", () => {
  test("emits changed workspace-relative directories", async () => {
    const far = fakeHost("far");
    const time = fakeTimers();
    const watcher = new ExplorerWatcher(async () => far.host, time.timers);
    const events: { workspaceId: string; root: string; paths: string[] }[] = [];
    watcher.onChange((event) => events.push(event));
    await watcher.setPane("pane-1", "workspace-1", "far", "/srv/proj", ["", "src"]);

    far.watches.find((watch) => watch.dir === "/srv/proj/src")?.options.onChange("a.ts");
    time.run();
    await watcher.dispose();

    expect(events).toEqual([{ workspaceId: "workspace-1", root: "/srv/proj", paths: ["src"] }]);
  });

  test("watches a pane's folders on the host its workspace runs on", async () => {
    const here = fakeHost("local");
    const far = fakeHost("far");
    const asked: string[] = [];
    const watcher = new ExplorerWatcher(async (hostId) => {
      asked.push(hostId);
      return hostId === "far" ? far.host : here.host;
    });
    await watcher.setPane("pane-1", "workspace-1", "far", "/srv/proj", [""]);
    await watcher.setPane("pane-2", "workspace-2", "local", "/srv/proj", [""]);

    expect(open(far.watches)).toEqual(["/srv/proj"]);
    expect(open(here.watches)).toEqual(["/srv/proj"]);
    expect(new Set(asked)).toEqual(new Set(["far", "local"]));
    await watcher.dispose();
  });

  test("a change on one host does not refresh another host's pane at the same path", async () => {
    const here = fakeHost("local");
    const far = fakeHost("far");
    const time = fakeTimers();
    const watcher = new ExplorerWatcher(
      async (hostId) => (hostId === "far" ? far.host : here.host),
      time.timers,
    );
    const events: { workspaceId: string; root: string; paths: string[] }[] = [];
    watcher.onChange((event) => events.push(event));
    await watcher.setPane("pane-1", "workspace-far", "far", "/srv/proj", [""]);
    await watcher.setPane("pane-2", "workspace-here", "local", "/srv/proj", [""]);

    far.watches[0]?.options.onChange("x");
    time.run();

    expect(events).toEqual([{ workspaceId: "workspace-far", root: "/srv/proj", paths: [""] }]);
    await watcher.dispose();
  });

  test("stops watching a pane that is forgotten", async () => {
    const far = fakeHost("far");
    const time = fakeTimers();
    const watcher = new ExplorerWatcher(async () => far.host, time.timers);
    const events: unknown[] = [];
    watcher.onChange((event) => events.push(event));
    await watcher.setPane("pane-1", "workspace-1", "far", "/srv/proj", [""]);
    await watcher.forgetPane("pane-1");

    expect(open(far.watches)).toEqual([]);
    expect(time.pending).toBe(false);
    await watcher.dispose();
    expect(events).toHaveLength(0);
  });

  test("a host that cannot be reached fails the pane's request, and the other panes still watch", async () => {
    const here = fakeHost("local");
    const watcher = new ExplorerWatcher(async (hostId) => {
      if (hostId === "far") throw new Error("host far is down");
      return here.host;
    });
    await watcher.setPane("pane-2", "workspace-2", "local", "/srv/proj", [""]);
    await expect(watcher.setPane("pane-1", "workspace-1", "far", "/srv/x", [""])).rejects.toThrow(
      "host far is down",
    );
    expect(open(here.watches)).toEqual(["/srv/proj"]);
    await watcher.dispose();
  });

  test("a host that cannot watch fails the pane's request", async () => {
    const far = fakeHost("far");
    far.host.fs.watch = async () => {
      throw new Error("this host cannot watch");
    };
    const watcher = new ExplorerWatcher(async () => far.host);
    await expect(
      watcher.setPane("pane-1", "workspace-1", "far", "/srv/proj", [""]),
    ).rejects.toThrow("this host cannot watch");
    await watcher.dispose();
  });
});
