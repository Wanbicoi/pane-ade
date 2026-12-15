/// <reference types="bun" />
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { ClientRuntime } from "@pane-ade/ui";
import { createTestRuntime } from "@pane-ade/ui/test-support";
import type { ExplorerListing } from "../shared/index.ts";

const listed: string[] = [];
const fetched: (string | null)[] = [];
const dirs: string[] = [];
const syncCalls: boolean[] = [];
let respond: ((relative: string) => Promise<ExplorerListing>) | null = null;
let syncRespond: (() => Promise<unknown>) | null = null;
mock.module("./api.ts", () => ({
  listDirectory: (
    _workspaceId: string,
    _root: string,
    dir: string,
    options: { relative: string },
  ) => {
    listed.push(options.relative);
    dirs.push(dir);
    return respond ? respond(options.relative) : new Promise(() => {});
  },
  fetchGitChanges: (_workspaceId: string, _root: string, range: string | null) => {
    fetched.push(range);
    return new Promise(() => {});
  },
  fetchGitStatus: (_workspaceId: string, _root: string, options: { fetch: boolean }) => {
    syncCalls.push(options.fetch);
    return syncRespond ? syncRespond() : new Promise(() => {});
  },
  watchPane: () => {},
}));

const { useExplorerState } = await import("./state.ts");
const { readExplorerView } = await import("./view.ts");

let runtime: ClientRuntime | null = null;

afterEach(() => {
  runtime?.disposeAll();
  runtime = null;
});

beforeEach(() => {
  // NOTE: The view (open folders, focused row) lives in the client store, so each test gets a fresh one.
  runtime = createTestRuntime([]);
  listed.length = 0;
  dirs.length = 0;
  syncCalls.length = 0;
  respond = null;
  syncRespond = null;
  useExplorerState.setState({ panes: {} });
  useExplorerState.getState().activate("p", "w", "/w", null);
  listed.length = 0;
  syncCalls.length = 0;
});

const pane = () => useExplorerState.getState().panes.p;

describe("explorer follow", () => {
  test("follow is on by default and toggles", () => {
    expect(pane()?.followEditor).toBe(true);
    useExplorerState.getState().toggleFollow("p");
    expect(pane()?.followEditor).toBe(false);
  });

  test("reveal expands missing ancestors, loads them and focuses the file", () => {
    useExplorerState.getState().reveal("p", "src/a/b.ts");
    expect(readExplorerView("p").expanded).toEqual(["", "src", "src/a"]);
    expect(readExplorerView("p").focus).toBe("src/a/b.ts");
    expect(listed).toEqual(["src", "src/a"]);
  });

  test("reveal of an already visible file only moves focus", () => {
    useExplorerState.getState().reveal("p", "a.ts");
    expect(readExplorerView("p").expanded).toEqual([""]);
    expect(readExplorerView("p").focus).toBe("a.ts");
    expect(listed).toEqual([]);
  });
});

describe("explorer symlinks", () => {
  test("the workspace root is not its own ancestor", async () => {
    respond = async (relative) => ({ dir: "/w", relative, entries: [], truncated: false });

    useExplorerState.getState().reload("p", "");
    await Bun.sleep(0);

    expect(useExplorerState.getState().panes.p?.listings[""]).toBeDefined();
    expect(useExplorerState.getState().panes.p?.errors[""]).toBeFalsy();
  });

  test("refuses a listing whose real directory is one of its ancestors", async () => {
    respond = async (relative) => ({ dir: "/w", relative, entries: [], truncated: false });

    useExplorerState.getState().activate("cyc", "w", "/w", null);
    await Bun.sleep(0);
    useExplorerState.getState().toggleDir("cyc", "loop");
    await Bun.sleep(0);

    const state = useExplorerState.getState().panes.cyc;
    expect(state?.listings.loop).toBeUndefined();
    expect(state?.errors.loop).toContain("symlink cycle");
  });

  test("loads a symlinked folder by its absolute path and keeps the tree's relative key", async () => {
    respond = async (relative) => ({
      dir: `/outside/${relative}`,
      relative,
      entries: [],
      truncated: false,
    });

    useExplorerState.getState().activate("l", "w", "/w", null);
    useExplorerState.getState().toggleDir("l", "link");
    await Bun.sleep(0);

    expect(dirs).toContain("/w/link");
    expect(useExplorerState.getState().panes.l?.listings.link?.relative).toBe("link");
  });
});

describe("explorer sync", () => {
  const status = {
    repo: true,
    branch: "main",
    upstream: "origin/main",
    ahead: 2,
    behind: 1,
    fetchedAt: null,
    error: null,
  };

  test("stores the branch status and asks for a fetch when told to", async () => {
    syncRespond = async () => status;

    useExplorerState.getState().loadSync("p", { fetch: true });
    await Bun.sleep(0);
    expect(useExplorerState.getState().panes.p?.sync).toEqual({ kind: "ready", status });
    expect(syncCalls).toEqual([true]);
  });

  test("a failed status read shows its message", async () => {
    syncRespond = async () => {
      throw new Error("git status failed");
    };

    useExplorerState.getState().loadSync("p", { fetch: false });
    await Bun.sleep(0);
    expect(useExplorerState.getState().panes.p?.sync).toEqual({
      kind: "error",
      message: "git status failed",
    });
    expect(syncCalls).toEqual([false]);
  });

  test("switching workspace asks for the new branch status at once", async () => {
    syncRespond = async () => status;
    useExplorerState.getState().loadSync("p", { fetch: false });
    await Bun.sleep(0);
    syncCalls.length = 0;

    useExplorerState.getState().activate("p", "w2", "/w2", null);
    await Bun.sleep(0);
    expect(useExplorerState.getState().panes.p?.sync.kind).not.toBe("idle");
    expect(syncCalls).toEqual([false]);
  });
});

describe("explorer view sync", () => {
  test("folders a view opened from outside are fetched once", () => {
    runtime?.client.store
      .getState()
      .setView("p", { view: { expanded: ["", "docs", "docs/guide"], focus: "docs" } });

    useExplorerState.getState().sync("p", readExplorerView("p").expanded);
    useExplorerState.getState().sync("p", readExplorerView("p").expanded);

    expect(listed).toEqual(["docs", "docs/guide"]);
  });

  test("a view that opens nothing new fetches nothing", () => {
    useExplorerState.getState().sync("p", readExplorerView("p").expanded);

    expect(listed).toEqual([]);
  });
});

describe("explorer activate", () => {
  test("a folder that failed to load is not requested again when the pane re-activates", async () => {
    respond = () => Promise.reject(new Error("directory is missing"));
    useExplorerState.getState().reload("p", "");
    await Bun.sleep(0);
    expect(pane()?.errors[""]).toBe("directory is missing");
    listed.length = 0;

    useExplorerState.getState().activate("p", "w", "/w", null);
    useExplorerState.getState().activate("p", "w", "/w", null);

    expect(listed).toEqual([]);
  });

  test("a folder that loaded is reloaded when the pane re-activates", async () => {
    respond = async (relative) => ({ dir: "/w", relative, entries: [], truncated: false });
    useExplorerState.getState().reload("p", "");
    await Bun.sleep(0);
    listed.length = 0;

    useExplorerState.getState().activate("p", "w", "/w", null);

    expect(listed).toEqual([""]);
  });

  test("reload retries a folder that failed", async () => {
    respond = () => Promise.reject(new Error("directory is missing"));
    useExplorerState.getState().reload("p", "");
    await Bun.sleep(0);
    listed.length = 0;

    useExplorerState.getState().reload("p", "");

    expect(listed).toEqual([""]);
  });
});

describe("explorer range", () => {
  beforeEach(() => {
    fetched.length = 0;
    useExplorerState.setState({ panes: {} });
  });

  test("a pane opened on a range lists that range's changes at once", () => {
    useExplorerState.getState().activate("r", "w", "/w", "main...HEAD");

    expect(useExplorerState.getState().panes.r?.changesOnly).toBe(true);
    expect(fetched).toEqual(["main...HEAD"]);
  });

  test("a pane with no range still starts as the whole tree and fetches no changes", () => {
    useExplorerState.getState().activate("r", "w", "/w", null);

    expect(useExplorerState.getState().panes.r?.changesOnly).toBe(false);
    expect(fetched).toEqual([]);
  });

  test("giving an open pane a range switches it to changes and fetches them", () => {
    useExplorerState.getState().activate("r", "w", "/w", null);

    useExplorerState.getState().activate("r", "w", "/w", "HEAD~2");

    expect(useExplorerState.getState().panes.r).toMatchObject({
      range: "HEAD~2",
      changesOnly: true,
    });
    expect(fetched).toEqual(["HEAD~2"]);
  });

  test("another range drops the old rows and fetches the new one", () => {
    useExplorerState.getState().activate("r", "w", "/w", "main");
    fetched.length = 0;

    useExplorerState.getState().activate("r", "w", "/w", "HEAD~1");

    expect(fetched).toEqual(["HEAD~1"]);
  });

  test("leaving the range keeps listing changes, now against HEAD", () => {
    useExplorerState.getState().activate("r", "w", "/w", "main");
    fetched.length = 0;

    useExplorerState.getState().activate("r", "w", "/w", null);

    expect(useExplorerState.getState().panes.r).toMatchObject({ range: null, changesOnly: true });
    expect(fetched).toEqual([null]);
  });

  test("the whole-tree toggle does nothing while a range is set", () => {
    useExplorerState.getState().activate("r", "w", "/w", "main");

    useExplorerState.getState().toggleChanges("r");

    expect(useExplorerState.getState().panes.r?.changesOnly).toBe(true);
  });
});
