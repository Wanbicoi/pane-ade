import { describe, expect, test } from "bun:test";
import { SEARCH_CONTRACT } from "../shared/wire.ts";
import { createSearchRouter } from "./router.ts";

type SearchRouterDeps = Parameters<typeof createSearchRouter>[0];

function deps(overrides: Partial<SearchRouterDeps> = {}): SearchRouterDeps {
  return {
    files: { search: async () => [], searchText: async () => ({ matches: [], partial: false }) },
    config: { sections: {} },
    workspaces: {
      get: async () => null,
      getActiveId: async () => null,
    },
    ...overrides,
  };
}

describe("search router", () => {
  test("files reads the file index", async () => {
    const caller = createSearchRouter(
      deps({
        files: {
          search: async () => [{ path: "/w/a", relative: "a" }],
          searchText: async () => ({
            matches: [{ path: "/w/a", relative: "a", line: 3, col: 1, text: "hi" }],
            partial: false,
          }),
        },
        config: { sections: {} },
        workspaces: {
          get: async () => ({
            id: "w1",
            host: "local",
            icon: "folder-open",
            path: "/w",
            name: "w",
            createdAt: 0,
            updatedAt: 0,
          }),
          getActiveId: async () => "w1",
        },
      }),
    ).createCaller({});
    expect(await caller.files({ q: "a" })).toEqual({
      files: [{ path: "/w/a", relative: "a" }],
    });
  });

  test("text reads content matches and their partial marker", async () => {
    const caller = createSearchRouter(
      deps({
        files: {
          search: async () => [],
          searchText: async () => ({
            matches: [{ path: "/w/a", relative: "a", line: 3, col: 1, text: "hi" }],
            partial: true,
          }),
        },
        config: { sections: {} },
        workspaces: {
          get: async () => ({
            id: "w1",
            host: "local",
            icon: "folder-open",
            path: "/w",
            name: "w",
            createdAt: 0,
            updatedAt: 0,
          }),
          getActiveId: async () => "w1",
        },
      }),
    ).createCaller({});
    expect(await caller.text({ q: "hi" })).toEqual({
      matches: [{ path: "/w/a", relative: "a", line: 3, col: 1, text: "hi" }],
      partial: true,
    });
  });

  test("files is empty with no active workspace", async () => {
    const caller = createSearchRouter(deps()).createCaller({});
    expect(await caller.files({ q: "a" })).toEqual({ files: [] });
  });
});

describe("search on another host", () => {
  const remote = {
    id: "w9",
    host: "devbox",
    icon: "folder-open",
    path: "/srv/app",
    name: "app",
    createdAt: 0,
    updatedAt: 0,
  };

  function remoteCaller() {
    const asked: { op: string; host: string; root: string }[] = [];
    const caller = createSearchRouter(
      deps({
        files: {
          search: async (host, root) => {
            asked.push({ op: "files", host, root });
            return [];
          },
          searchText: async (host, root) => {
            asked.push({ op: "text", host, root });
            return { matches: [], partial: false };
          },
        },
        workspaces: { get: async () => remote, getActiveId: async () => "w9" },
      }),
    ).createCaller({});
    return { caller, asked };
  }

  test("a file search runs on the workspace's host, in its folder", async () => {
    const { caller, asked } = remoteCaller();
    await caller.files({ q: "a" });
    expect(asked).toEqual([{ op: "files", host: "devbox", root: "/srv/app" }]);
  });

  test("a text search runs on the workspace's host, in its folder", async () => {
    const { caller, asked } = remoteCaller();
    await caller.text({ q: "a" });
    expect(asked).toEqual([{ op: "text", host: "devbox", root: "/srv/app" }]);
  });
});

describe("search router clamps", () => {
  const workspace = {
    id: "w1",
    host: "local",
    icon: "folder-open",
    path: "/w",
    name: "w",
    createdAt: 0,
    updatedAt: 0,
  };

  function capture() {
    const calls: { query: string; limit: number }[] = [];
    const caller = createSearchRouter(
      deps({
        files: {
          search: async (_host, _root, query, limit) => {
            calls.push({ query, limit });
            return [];
          },
          searchText: async (_host, _root, query, limit) => {
            calls.push({ query, limit });
            return { matches: [], partial: false };
          },
        },
        config: { sections: {} },
        workspaces: { get: async () => workspace, getActiveId: async () => "w1" },
      }),
    ).createCaller({});
    return { calls, caller };
  }

  test("a limit below one is raised to one", async () => {
    const { calls, caller } = capture();

    await caller.files({ q: "a", limit: 0 });
    await caller.files({ q: "a", limit: -5 });

    expect(calls.map((call) => call.limit)).toEqual([1, 1]);
  });

  test("a limit above two hundred is lowered to two hundred", async () => {
    const { calls, caller } = capture();

    await caller.files({ q: "a", limit: 10_000 });

    expect(calls[0]?.limit).toBe(200);
  });

  test("a non-integer limit is rejected at the input boundary", async () => {
    const { calls, caller } = capture();

    await expect(caller.files({ q: "a", limit: 2.5 })).rejects.toThrow();

    expect(calls).toEqual([]);
  });

  test("an omitted limit is fifty", async () => {
    const { calls, caller } = capture();

    await caller.text({ q: "a" });

    expect(calls[0]?.limit).toBe(50);
  });

  test("a query is cut to 256 characters before it reaches the index", async () => {
    const { calls, caller } = capture();

    await caller.files({ q: "a".repeat(300) });
    await caller.text({ q: "b".repeat(300) });

    expect(calls.map((call) => call.query.length)).toEqual([256, 256]);
  });

  test("the arguments a file search hands the service survive the JSON hop to the child", async () => {
    let seen: unknown[] = [];
    const caller = createSearchRouter(
      deps({
        files: {
          search: async (...args) => {
            seen = args;
            return [];
          },
          searchText: async () => ({ matches: [], partial: false }),
        },
        workspaces: { get: async () => workspace, getActiveId: async () => "w1" },
      }),
    ).createCaller({});

    await caller.files({ q: "a" });

    const wire: unknown = JSON.parse(JSON.stringify(seen));
    expect(SEARCH_CONTRACT.methods.search.params.safeParse(wire).success).toBe(true);
  });

  test("an explicit workspace is used and an unknown one returns nothing", async () => {
    const roots: string[] = [];
    const caller = createSearchRouter(
      deps({
        files: {
          search: async (_host, root) => {
            roots.push(root);
            return [];
          },
          searchText: async () => ({ matches: [], partial: false }),
        },
        config: { sections: {} },
        workspaces: {
          get: async (id) => (id === "w1" ? workspace : null),
          getActiveId: async () => null,
        },
      }),
    ).createCaller({});

    await caller.files({ q: "a", workspaceId: "w1" });
    expect(await caller.files({ q: "a", workspaceId: "gone" })).toEqual({ files: [] });

    expect(roots).toEqual(["/w"]);
  });
});
