import { describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "pathe";
import { createLocalHost } from "../../../../kernel/host/src/index.ts";
import type { GitService } from "../shared/contract/service.ts";
import type { GitWorkspaceLookup } from "./methods.ts";
import { createGitRouter } from "./router.ts";

type GitRouterDeps = Parameters<typeof createGitRouter>[0];

/** Stands in for the git pane, which behaves this way outside a repository. */
const gitOutsideRepo: GitService = {
  listChanges: async () => ({ repo: false, changes: [], truncated: false }),
  readFileDiff: async () => {
    throw new Error("not a git repository");
  },
  readFilePatch: async () => {
    throw new Error("not a git repository");
  },
  compareFiles: async () => ({ status: "ok", base: null, current: null }),
  fetchStatus: async () => ({
    repo: false,
    branch: null,
    upstream: null,
    ahead: null,
    behind: null,
    fetchedAt: null,
    error: null,
  }),
};

function unknown(id: string): never {
  throw new Error(`unknown workspace: ${id}`);
}

function deps(overrides: Partial<GitRouterDeps> = {}): GitRouterDeps {
  return {
    workspaces: {
      root: async (id) => unknown(id),
      resolve: async (id) => unknown(id),
      host: async (id) => unknown(id),
    },
    git: gitOutsideRepo,
    ...overrides,
  };
}

function lookup(root: string): GitWorkspaceLookup {
  return {
    root: async (id) => (id === "w1" ? root : unknown(id)),
    resolve: async (id, path) => (id === "w1" ? resolve(root, path) : unknown(id)),
    host: async (id) => (id === "w1" ? createLocalHost() : unknown(id)),
  };
}

describe("git router", () => {
  test("readDiff rejects outside a git repository", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "pane-ade-router-diff-")));
    try {
      writeFileSync(join(root, "note.txt"), "hello\n");
      const caller = createGitRouter(deps({ workspaces: lookup(root) })).createCaller({});
      await expect(caller.readDiff({ workspaceId: "w1", path: "note.txt" })).rejects.toThrow(
        "not a git repository",
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("readDiff rejects an unknown workspace", async () => {
    const caller = createGitRouter(deps()).createCaller({});
    await expect(caller.readDiff({ workspaceId: "ghost", path: "note.txt" })).rejects.toThrow(
      "unknown workspace",
    );
  });

  test("a root names the folder git reads, outside the workspace", async () => {
    const seen: { listed?: string; diffed?: [string, string] } = {};
    const git: GitService = {
      ...gitOutsideRepo,
      listChanges: async (_host, root) => {
        seen.listed = root;
        return { repo: true, changes: [], truncated: false };
      },
      readFileDiff: async (_host, root, target) => {
        seen.diffed = [root, target];
        return { status: "ok", base: null, current: "x\n" };
      },
    };
    const caller = createGitRouter(deps({ workspaces: lookup("/work/space"), git })).createCaller(
      {},
    );
    await caller.listChanges({ workspaceId: "w1", root: "/work/tree", range: "main...HEAD" });
    await caller.readDiff({ workspaceId: "w1", root: "/work/tree", path: "a/b.txt" });
    expect(seen.listed).toBe("/work/tree");
    expect(seen.diffed).toEqual(["/work/tree", "/work/tree/a/b.txt"]);
  });

  /** Runs one readDiff with `against` and reports what git was asked, and whether HEAD was read. */
  async function compareVia(
    against: string,
  ): Promise<{ compared?: [string, string]; read: boolean }> {
    const seen: { compared?: [string, string]; read: boolean } = { read: false };
    const git: GitService = {
      ...gitOutsideRepo,
      readFileDiff: async () => {
        seen.read = true;
        return { status: "ok", base: null, current: null };
      },
      compareFiles: async (_host, base, current) => {
        seen.compared = [base, current];
        return { status: "ok", base: "a\n", current: "b\n" };
      },
    };
    const caller = createGitRouter(deps({ workspaces: lookup("/work/space"), git })).createCaller(
      {},
    );
    await caller.readDiff({ workspaceId: "w1", path: "b.json", against });
    return seen;
  }

  test("a relative against path starts at the workspace folder", async () => {
    const seen = await compareVia("a.json");
    expect(seen.compared).toEqual(["/work/space/a.json", "/work/space/b.json"]);
    expect(seen.read).toBe(false);
  });

  test("an absolute against path is read as given", async () => {
    const seen = await compareVia("/etc/a.json");
    expect(seen.compared).toEqual(["/etc/a.json", "/work/space/b.json"]);
    expect(seen.read).toBe(false);
  });
});
