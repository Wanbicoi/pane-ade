import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GitService } from "@pane-ade/contracts/git";
import { createLocalHost } from "../../../../kernel/host/src/index.ts";
import type { ExplorerListing } from "../shared/index.ts";
import type { ExplorerWorkspaceLookup } from "./methods.ts";
import { createExplorerRouter } from "./router.ts";
import { ExplorerWatcher } from "./watcher.ts";

const localHosts = async () => createLocalHost();

type ExplorerRouterDeps = Parameters<typeof createExplorerRouter>[0];

function lookup(root: string): ExplorerWorkspaceLookup {
  return {
    root: async (id) => {
      if (id !== "w1") throw new Error(`unknown workspace: ${id}`);
      return root;
    },
    host: async () => createLocalHost(),
    locate: async (_id, path) => {
      try {
        return { ok: true, path: realpathSync(path) };
      } catch {
        return { ok: false, reason: "missing" };
      }
    },
  };
}

const noRepoGit: GitService = {
  listChanges: async () => ({ repo: false, changes: [], truncated: false }),
  readFileDiff: async () => {
    throw new Error("not a repository");
  },
  readFilePatch: async () => {
    throw new Error("not a repository");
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

function deps(overrides: Partial<ExplorerRouterDeps> = {}): ExplorerRouterDeps {
  return {
    explorerWatcher: new ExplorerWatcher(localHosts),
    workspaces: {
      root: async (id) => {
        throw new Error(`unknown workspace: ${id}`);
      },
      host: async (id) => {
        throw new Error(`unknown workspace: ${id}`);
      },
      locate: async () => ({ ok: false, reason: "missing" }),
    },
    config: { sections: {} },
    git: noRepoGit,
    ...overrides,
  };
}

describe("explorer router", () => {
  test("list reads a workspace directory", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "pane-ade-router-explorer-")));
    try {
      writeFileSync(join(root, "hello.txt"), "hi\n");
      const watcher = new ExplorerWatcher(localHosts);
      try {
        const caller = createExplorerRouter(
          deps({ explorerWatcher: watcher, workspaces: lookup(root) }),
        ).createCaller({});
        const listing = (await caller.list({
          workspaceId: "w1",
          root,
          dir: root,
          relative: "",
        })) as ExplorerListing;
        expect(listing.entries.map((entry) => entry.name)).toEqual(["hello.txt"]);
      } finally {
        await watcher.dispose();
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test.skipIf(process.platform === "win32")(
    "list follows a directory symlink out of the workspace",
    async () => {
      const base = realpathSync(mkdtempSync(join(tmpdir(), "pane-ade-router-link-")));
      const root = join(base, "root");
      const outside = join(base, "outside");
      try {
        mkdirSync(root);
        mkdirSync(outside);
        writeFileSync(join(outside, "shared.txt"), "hi\n");
        symlinkSync(outside, join(root, "link"));
        const watcher = new ExplorerWatcher(localHosts);
        try {
          const caller = createExplorerRouter(
            deps({ explorerWatcher: watcher, workspaces: lookup(root) }),
          ).createCaller({});
          const listing = (await caller.list({
            workspaceId: "w1",
            root,
            dir: join(root, "link"),
            relative: "link",
          })) as ExplorerListing;
          expect(listing.dir).toBe(outside);
          expect(listing.entries.map((entry) => entry.name)).toEqual(["shared.txt"]);
        } finally {
          await watcher.dispose();
        }
      } finally {
        rmSync(base, { recursive: true, force: true });
      }
    },
  );

  test("watch tracks a pane and gitChanges reports a plain dir", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "pane-ade-router-watch-")));
    try {
      const watcher = new ExplorerWatcher(localHosts);
      try {
        const caller = createExplorerRouter(
          deps({ explorerWatcher: watcher, workspaces: lookup(root) }),
        ).createCaller({});
        expect(await caller.watch({ paneId: "p1", workspaceId: "w1", root, paths: [""] })).toBe(
          null,
        );
        expect(await caller.gitChanges({ workspaceId: "w1", root })).toEqual({
          repo: false,
          changes: [],
          truncated: false,
        });
      } finally {
        await watcher.dispose();
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("gitStatus reports a missing repository", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "pane-ade-router-sync-")));
    try {
      const watcher = new ExplorerWatcher(localHosts);
      try {
        const caller = createExplorerRouter(
          deps({ explorerWatcher: watcher, workspaces: lookup(root) }),
        ).createCaller({});
        expect(await caller.gitStatus({ workspaceId: "w1", root, fetch: false })).toEqual({
          repo: false,
          branch: null,
          upstream: null,
          ahead: null,
          behind: null,
          fetchedAt: null,
          error: null,
        });
      } finally {
        await watcher.dispose();
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("rejects an unknown workspace", async () => {
    const watcher = new ExplorerWatcher(localHosts);
    try {
      const caller = createExplorerRouter(deps({ explorerWatcher: watcher })).createCaller({});
      await expect(
        caller.list({ workspaceId: "ghost", root: "/", dir: "/", relative: "" }),
      ).rejects.toThrow("unknown workspace");
    } finally {
      await watcher.dispose();
    }
  });

  test("list reads a folder outside the workspace as its own tree", async () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "pane-ade-router-outside-")));
    const workspace = join(base, "workspace");
    const outside = join(base, "outside");
    try {
      mkdirSync(workspace);
      mkdirSync(outside);
      writeFileSync(join(outside, "elsewhere.txt"), "hi\n");
      const watcher = new ExplorerWatcher(localHosts);
      try {
        const caller = createExplorerRouter(
          deps({ explorerWatcher: watcher, workspaces: lookup(workspace) }),
        ).createCaller({});
        const listing = (await caller.list({
          workspaceId: "w1",
          root: outside,
          dir: outside,
          relative: "",
        })) as ExplorerListing;
        expect(listing.entries.map((entry) => entry.name)).toEqual(["elsewhere.txt"]);
      } finally {
        await watcher.dispose();
      }
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
