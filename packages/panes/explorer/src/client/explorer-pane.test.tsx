import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { CONTRACT_VERSION } from "@pane-ade/sdk";
import type { ClientManifest } from "@pane-ade/sdk/client";
import { type ClientRuntime, type Pane, seedClientState, seedStore } from "@pane-ade/ui";
import { ClientProvider, createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ExplorerEntry, ExplorerListing } from "../shared/index.ts";
import { ExplorerPane } from "./ExplorerPane.tsx";
import { explorerClientManifest } from "./manifest.tsx";
import { useExplorerState } from "./state.ts";

const NOW = 1_700_000_000_000;

beforeEach(() => {
  setSystemTime(new Date(NOW));
});

afterEach(() => {
  setSystemTime();
  cleanup();
  // NOTE: The pane's store outlives a test file; start each test with an empty tree.
  seedStore(useExplorerState, { panes: {} });
});

const ROOT = "/home/user/pane-ade";

const PANE = {
  id: "p1",
  surfaceId: "w1",
  type: "explorer",
  config: {},
  sort: 0,
  createdAt: 0,
  updatedAt: 0,
};

function entry(relative: string, kind: ExplorerEntry["kind"]): ExplorerEntry {
  return {
    name: relative.split("/").pop() ?? relative,
    path: `${ROOT}/${relative}`,
    relative,
    kind,
  };
}

function listing(relative: string, entries: ExplorerEntry[]): ExplorerListing {
  return { dir: relative ? `${ROOT}/${relative}` : ROOT, relative, entries, truncated: false };
}

const TREE: Record<string, ExplorerListing> = {
  "": listing("", [entry("docs", "dir"), entry("packages", "dir"), entry("README.md", "file")]),
  docs: listing("docs", [entry("docs/guide.md", "file")]),
  packages: listing("packages", [entry("packages/sdk.ts", "file")]),
};

const CHANGES = {
  repo: true,
  truncated: false,
  changes: [
    { path: "docs/guide.md", status: "modified" },
    { path: "README.md", status: "added" },
  ],
};

const SYNC = {
  repo: true,
  branch: "main",
  upstream: "origin/main",
  ahead: 2,
  behind: 1,
  fetchedAt: null,
  error: null,
};

interface Opened {
  path: string;
  request: unknown;
}

function setup(options: { failListing?: boolean; diffOpener?: boolean } = {}): {
  runtime: ClientRuntime;
  opened: Opened[];
  user: ReturnType<typeof userEvent.setup>;
  trpc: ReturnType<typeof fakeTrpc>;
} {
  const opened: Opened[] = [];
  const opener: ClientManifest = {
    id: "test-opener",
    version: "0.1.0",
    contract: CONTRACT_VERSION,
    activate(ctx) {
      ctx.registerOpener({
        kinds: ["file"],
        ...(options.diffOpener ? { view: "diff" } : {}),
        open(target, request) {
          opened.push({ path: target.kind === "file" ? target.path : "", request });
          return { type: "editor", config: {} };
        },
      });
    },
  };
  const trpc = fakeTrpc({
    query(path, input) {
      if (path === "explorer.gitChanges") return CHANGES;
      if (path === "explorer.gitStatus") return SYNC;
      if (path !== "explorer.list") return undefined;
      if (options.failListing) throw new Error("permission denied");
      const relative = (input as { relative: string }).relative;
      return TREE[relative] ?? listing(relative, []);
    },
  });
  const runtime = createTestRuntime([explorerClientManifest, opener], { trpc: trpc.client });
  seedClientState({
    connected: true,
    workspaces: [
      {
        id: "w1",
        name: "pane-ade",
        host: "local",
        icon: "folder-open",
        path: ROOT,
        createdAt: 0,
        updatedAt: 0,
      },
    ],
    activeWorkspaceId: "w1",
    panes: [PANE],
    focusedPaneId: PANE.id,
  });
  return { runtime, opened, user: userEvent.setup(), trpc };
}

function mount(runtime: ClientRuntime, pane: Pane = PANE) {
  return render(
    <ClientProvider runtime={runtime}>
      <ExplorerPane pane={pane} />
    </ClientProvider>,
  );
}

async function tree() {
  return screen.findByRole("tree", { name: "pane-ade explorer" });
}

async function row(name: string) {
  const found = await screen.findByRole("treeitem", { name });
  return found;
}

function focusedRow(): HTMLElement {
  const selected = screen
    .getAllByRole("treeitem")
    .filter((item) => item.getAttribute("aria-selected") === "true");
  if (selected.length !== 1) throw new Error(`expected one focused row, found ${selected.length}`);
  return selected[0] as HTMLElement;
}

describe("the explorer tree", () => {
  test("shows the branch and its divergence in the toolbar", async () => {
    const { runtime } = setup();
    mount(runtime);

    const sync = await screen.findByTitle("main → origin/main ↑2 ↓1 · never fetched");
    expect(sync.textContent).toBe("main ↑2 ↓1");
  });

  test("lists the workspace root under an accessible tree name", async () => {
    const { runtime } = setup();
    mount(runtime);

    const found = await tree();
    expect(
      within(found)
        .getAllByRole("treeitem")
        .map((item) => item.textContent),
    ).toEqual(["docs", "packages", "README.md"]);
  });

  test("arrow keys move a roving focus over the visible rows", async () => {
    const { runtime, user } = setup();
    mount(runtime);

    const docs = await row("docs");
    act(() => docs.focus());
    expect(focusedRow().textContent).toBe("docs");

    await user.keyboard("{ArrowDown}");
    expect(focusedRow().textContent).toBe("packages");

    await user.keyboard("{ArrowDown}");
    expect(focusedRow().textContent).toBe("README.md");

    await user.keyboard("{ArrowUp}");
    expect(focusedRow().textContent).toBe("packages");

    await user.keyboard("{End}");
    expect(focusedRow().textContent).toBe("README.md");

    await user.keyboard("{Home}");
    expect(focusedRow().textContent).toBe("docs");
  });

  test("ArrowRight expands a directory and ArrowLeft collapses it", async () => {
    const { runtime, user } = setup();
    mount(runtime);

    const docs = await row("docs");
    expect(docs.getAttribute("aria-expanded")).toBe("false");

    act(() => docs.focus());
    await user.keyboard("{ArrowRight}");

    const guide = await row("guide.md");
    expect(guide).toBeTruthy();
    expect((await row("docs")).getAttribute("aria-expanded")).toBe("true");

    await user.keyboard("{ArrowLeft}");
    expect((await row("docs")).getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("treeitem", { name: "guide.md" })).toBeNull();
  });

  test("Enter opens a file through the registered opener", async () => {
    const { runtime, opened, user } = setup();
    mount(runtime);

    const readme = await row("README.md");
    act(() => readme.focus());
    await user.keyboard("{Enter}");

    expect(opened).toEqual([
      {
        path: `${ROOT}/README.md`,
        request: {
          target: { kind: "file", path: `${ROOT}/README.md` },
          placement: "tab",
          focus: false,
        },
      },
    ]);
  });

  test("a failed listing shows the message and retries from the row", async () => {
    let attempts = 0;
    const trpc = fakeTrpc({
      query(path, input) {
        if (path === "explorer.gitStatus") return SYNC;
        if (path !== "explorer.list") return undefined;
        attempts += 1;
        const relative = (input as { relative: string }).relative;
        if (attempts === 1 && relative === "") throw new Error("permission denied");
        return TREE[relative] ?? listing(relative, []);
      },
    });
    const runtime = createTestRuntime([explorerClientManifest], { trpc: trpc.client });
    seedClientState({
      workspaces: [
        {
          id: "w1",
          name: "pane-ade",
          host: "local",
          icon: "folder-open",
          path: ROOT,
          createdAt: 0,
          updatedAt: 0,
        },
      ],
      activeWorkspaceId: "w1",
      panes: [PANE],
    });
    const user = userEvent.setup();
    mount(runtime);

    expect((await screen.findByRole("alert")).textContent).toBe("permission denied");
    await user.click(screen.getByRole("button", { name: "retry" }));

    expect(await screen.findByRole("treeitem", { name: "README.md" })).toBeTruthy();
    expect(attempts).toBe(2);
  });
});

describe("the explorer on a folder", () => {
  test("starts its tree at the folder a link opened, named for it", async () => {
    const { runtime, trpc } = setup();
    mount(runtime, { ...PANE, config: { root: "/etc/nixos" } });

    expect(await screen.findByRole("tree", { name: "nixos explorer" })).toBeTruthy();
    expect(trpc.queries).toContainEqual({
      path: "explorer.list",
      input: {
        workspaceId: "w1",
        root: "/etc/nixos",
        dir: "/etc/nixos",
        relative: "",
        showHidden: false,
      },
    });
  });
});

describe("the explorer on a git range", () => {
  const RANGED: Pane = { ...PANE, config: { range: "main...HEAD" } };

  test("lists the files the range changes as a changed-files tree", async () => {
    const { runtime } = setup();
    mount(runtime, RANGED);

    expect(await screen.findByRole("tree", { name: "pane-ade changed files" })).toBeTruthy();
    expect(await screen.findByRole("treeitem", { name: /guide\.md/ })).toBeTruthy();
  });

  test("shows the range it lists", async () => {
    const { runtime } = setup();
    mount(runtime, RANGED);

    expect(await screen.findByText("main...HEAD")).toBeTruthy();
  });

  test("asks git for the changes of that range", async () => {
    const { runtime, trpc } = setup();
    mount(runtime, RANGED);

    await screen.findByRole("treeitem", { name: /guide\.md/ });

    expect(trpc.queries).toContainEqual({
      path: "explorer.gitChanges",
      input: { workspaceId: "w1", root: ROOT, range: "main...HEAD" },
    });
  });

  test("lists another workspace's changes when the config names it", async () => {
    const { runtime, trpc } = setup();
    seedClientState({
      workspaces: [
        {
          id: "w1",
          name: "pane-ade",
          host: "local",
          icon: "folder-open",
          path: ROOT,
          createdAt: 0,
          updatedAt: 0,
        },
        {
          id: "w2",
          name: "worktree",
          host: "local",
          icon: "folder-open",
          path: `${ROOT}-wt`,
          createdAt: 0,
          updatedAt: 0,
        },
      ],
    });
    mount(runtime, { ...RANGED, config: { range: "main...HEAD", workspaceId: "w2" } });

    expect(await screen.findByRole("tree", { name: "worktree changed files" })).toBeTruthy();
    expect(trpc.queries).toContainEqual({
      path: "explorer.gitChanges",
      input: { workspaceId: "w2", root: "/home/user/pane-ade-wt", range: "main...HEAD" },
    });
  });

  describe("while changes mode is on", () => {
    function pollEvery(seconds: number): void {
      seedClientState({
        config: {
          keymap: { leader: "ctrl+b", timeoutMs: 1000, bindings: {} },
          sections: { explorer: { changesPollSeconds: seconds } },
        },
      });
    }

    const changeQueries = (trpc: ReturnType<typeof fakeTrpc>): number =>
      trpc.queries.filter((call) => call.path === "explorer.gitChanges").length;

    function recordIntervals(): { ticks: Map<number, () => void>; restore(): void } {
      const ticks = new Map<number, () => void>();
      const original = globalThis.setInterval;
      globalThis.setInterval = ((handler: () => void, ms?: number) => {
        if (typeof ms === "number") ticks.set(ms, handler);
        return original(handler, ms);
      }) as typeof setInterval;
      return {
        ticks,
        restore: () => {
          globalThis.setInterval = original;
        },
      };
    }

    test("asks git for the changes again every changesPollSeconds", async () => {
      const recorder = recordIntervals();
      try {
        const { runtime, trpc } = setup();
        pollEvery(7);
        mount(runtime, RANGED);
        await screen.findByRole("treeitem", { name: /guide\.md/ });
        const before = changeQueries(trpc);

        act(() => recorder.ticks.get(7000)?.());

        await waitFor(() => expect(changeQueries(trpc)).toBeGreaterThan(before));
      } finally {
        recorder.restore();
      }
    });

    test("starts no changes timer when changesPollSeconds is 0", async () => {
      const recorder = recordIntervals();
      try {
        const { runtime } = setup();
        pollEvery(0);
        mount(runtime, RANGED);
        await screen.findByRole("treeitem", { name: /guide\.md/ });

        expect([...recorder.ticks.keys()]).not.toContain(5000);
        expect([...recorder.ticks.keys()]).not.toContain(0);
      } finally {
        recorder.restore();
      }
    });
  });

  describe("with a review of the same range open", () => {
    const REVIEW: Pane = {
      ...PANE,
      id: "r1",
      type: "review",
      config: { range: "main...HEAD" },
    };

    function scrollReviewTo(top: string): void {
      seedClientState({
        panes: [PANE, REVIEW],
        views: { r1: { view: { top } } },
      });
    }

    test("highlights the file the review is scrolled to", async () => {
      const { runtime } = setup();
      mount(runtime, RANGED);
      await screen.findByRole("treeitem", { name: /guide\.md/ });

      act(() => scrollReviewTo("docs/guide.md"));

      await waitFor(() => expect(focusedRow().textContent).toContain("guide.md"));
      act(() => scrollReviewTo("README.md"));
      await waitFor(() => expect(focusedRow().textContent).toContain("README.md"));
    });

    test("keeps a clicked row until the review scrolls again", async () => {
      const { runtime, user } = setup();
      mount(runtime, RANGED);
      act(() => scrollReviewTo("docs/guide.md"));
      await waitFor(() => expect(focusedRow().textContent).toContain("guide.md"));

      await user.click(await screen.findByRole("treeitem", { name: /README\.md/ }));

      expect(focusedRow().textContent).toContain("README.md");
    });

    test("ignores a review of another range", async () => {
      const { runtime } = setup();
      mount(runtime, RANGED);
      await screen.findByRole("treeitem", { name: /guide\.md/ });
      const other = { ...REVIEW, config: { range: "HEAD" } };

      act(() =>
        seedClientState({ panes: [PANE, other], views: { r1: { view: { top: "README.md" } } } }),
      );

      expect(
        screen
          .queryAllByRole("treeitem")
          .filter((item) => item.getAttribute("aria-selected") === "true"),
      ).toHaveLength(0);
    });
  });

  test("opening a changed file asks for its diff against the range", async () => {
    const { runtime, opened, user } = setup({ diffOpener: true });
    mount(runtime, RANGED);

    await user.click(await screen.findByRole("treeitem", { name: /README\.md/ }));

    expect(opened[0]?.request).toMatchObject({
      view: {
        id: "diff",
        data: { workspaceId: "w1", path: "README.md", range: "main...HEAD" },
      },
    });
  });
});

describe("restoring a place", () => {
  test("a view put there by a restore opens its folders, focuses the row and marks it", async () => {
    const { runtime } = setup();
    runtime.client.store.getState().setView(PANE.id, {
      view: { expanded: ["", "packages"], focus: "packages/sdk.ts" },
      restoredAt: NOW,
    });
    mount(runtime);

    const restored = await row("sdk.ts");

    expect(restored.getAttribute("aria-selected")).toBe("true");
    expect(restored.getAttribute("data-restored")).toBe("true");
    expect((await row("docs")).getAttribute("data-restored")).toBe("false");
  });

  test("an old stamp opens the same place without marking it", async () => {
    const { runtime } = setup();
    runtime.client.store.getState().setView(PANE.id, {
      view: { expanded: ["", "packages"], focus: "packages/sdk.ts" },
      restoredAt: NOW - 60_000,
    });
    mount(runtime);

    expect((await row("sdk.ts")).getAttribute("data-restored")).toBe("false");
  });

  test("clicking a row records it as the pane's view", async () => {
    const { runtime, user } = setup();
    mount(runtime);

    await user.click(await row("README.md"));

    expect(runtime.client.store.getState().views[PANE.id]?.view).toEqual({
      expanded: [""],
      focus: "README.md",
    });
  });
});
