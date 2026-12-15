import { describe, expect, test } from "bun:test";
import type { Host, HostWatchOptions } from "./host.ts";
import { HostWatchSet, type WatchedChange } from "./host-watch-set.ts";
import { createLocalHost } from "./local-host.ts";

interface Opened {
  dir: string;
  options: HostWatchOptions;
  closed: boolean;
}

function fakeHost(
  id: string,
  refuse?: (dir: string) => Error | null,
): { host: Host; opened: Opened[] } {
  const opened: Opened[] = [];
  const base = createLocalHost();
  const host: Host = {
    ...base,
    id,
    fs: {
      ...base.fs,
      watch: async (dir, options) => {
        const refused = refuse?.(dir);
        if (refused) throw refused;
        const watch = { dir, options, closed: false };
        opened.push(watch);
        return {
          close: () => {
            watch.closed = true;
          },
        };
      },
    },
  };
  return { host, opened };
}

const live = (opened: Opened[]): string[] =>
  opened.filter((watch) => !watch.closed).map((watch) => watch.dir);

describe("HostWatchSet", () => {
  test("opens what is wanted once, and closes what no longer is", async () => {
    const far = fakeHost("far");
    const set = new HostWatchSet(() => undefined);
    await set.sync([
      { host: far.host, dir: "/a" },
      { host: far.host, dir: "/b" },
      { host: far.host, dir: "/a" },
    ]);
    expect(live(far.opened)).toEqual(["/a", "/b"]);
    await set.sync([{ host: far.host, dir: "/b" }]);
    expect(live(far.opened)).toEqual(["/b"]);
    expect(far.opened).toHaveLength(2);
    await set.dispose();
    expect(live(far.opened)).toEqual([]);
  });

  test("the same path on two hosts is two watches", async () => {
    const here = fakeHost("local");
    const far = fakeHost("far");
    const set = new HostWatchSet(() => undefined);
    await set.sync([
      { host: here.host, dir: "/a" },
      { host: far.host, dir: "/a" },
    ]);
    expect(live(here.opened)).toEqual(["/a"]);
    expect(live(far.opened)).toEqual(["/a"]);
    await set.dispose();
  });

  test("a change names its host, directory and entry", async () => {
    const far = fakeHost("far");
    const changes: WatchedChange[] = [];
    const set = new HostWatchSet((change) => changes.push(change));
    await set.sync([{ host: far.host, dir: "/a" }]);
    far.opened[0]?.options.onChange("x.txt");
    expect(changes).toEqual([{ host: far.host, dir: "/a", name: "x.txt" }]);
    await set.dispose();
  });

  test("a missing or unreadable directory is not a failure, and is tried again", async () => {
    let missing = true;
    const far = fakeHost("far", () =>
      missing ? Object.assign(new Error("gone"), { code: "ENOENT" }) : null,
    );
    const set = new HostWatchSet(() => undefined);
    expect(await set.sync([{ host: far.host, dir: "/a" }])).toEqual([]);
    missing = false;
    expect(await set.sync([{ host: far.host, dir: "/a" }])).toEqual([]);
    expect(live(far.opened)).toEqual(["/a"]);
    await set.dispose();
  });

  test("a host that cannot watch is a failure, and the other directories are still watched", async () => {
    const far = fakeHost("far", (dir) => (dir === "/bad" ? new Error("cannot watch") : null));
    const set = new HostWatchSet(() => undefined);
    const failures = await set.sync([
      { host: far.host, dir: "/bad" },
      { host: far.host, dir: "/good" },
    ]);
    expect(failures.map((failure) => failure.message)).toEqual(["cannot watch"]);
    expect(live(far.opened)).toEqual(["/good"]);
    await set.dispose();
  });

  test("a watch that ends by itself is opened again by the next sync", async () => {
    const far = fakeHost("far");
    const set = new HostWatchSet(() => undefined);
    await set.sync([{ host: far.host, dir: "/a" }]);
    const first = far.opened[0];
    if (first) first.closed = true;
    first?.options.onEnd?.(new Error("connection lost"));
    await set.sync([{ host: far.host, dir: "/a" }]);
    expect(far.opened).toHaveLength(2);
    expect(live(far.opened)).toEqual(["/a"]);
    await set.dispose();
  });

  test("keeps no more than the limit, in name order", async () => {
    const far = fakeHost("far");
    const set = new HostWatchSet(() => undefined);
    const dirs = Array.from({ length: 250 }, (_, index) => `/d${String(index).padStart(3, "0")}`);
    await set.sync(dirs.map((dir) => ({ host: far.host, dir })));
    expect(live(far.opened)).toHaveLength(200);
    expect(live(far.opened)[0]).toBe("/d000");
    await set.dispose();
  });

  test("watches nothing after dispose", async () => {
    const far = fakeHost("far");
    const set = new HostWatchSet(() => undefined);
    await set.dispose();
    await set.sync([{ host: far.host, dir: "/a" }]);
    expect(far.opened).toEqual([]);
  });
});
