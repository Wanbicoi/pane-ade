import type { Pane } from "@pane-ade/sdk";
import type { CssHooksScenario } from "@pane-ade/sdk/client";
import { seedClientState, seedStore } from "@pane-ade/ui";
import type { ExplorerEntry, ExplorerEntryKind, ExplorerListing } from "../shared/index.ts";
import { ExplorerPane } from "./ExplorerPane.tsx";
import { type ExplorerPaneState, useExplorerState } from "./state.ts";
import type { ExplorerView } from "./view.ts";

const ROOT = "/home/user/pane-ade";
const RANGE = "main...HEAD";
const PANE = {
  id: "p1",
  surfaceId: "w1",
  type: "explorer",
  config: {},
  sort: 0,
  createdAt: 0,
  updatedAt: 0,
} satisfies Pane;

function entry(relative: string, kind: ExplorerEntryKind): ExplorerEntry {
  return {
    name: relative.split("/").pop() ?? relative,
    path: `${ROOT}/${relative}`,
    relative,
    kind,
  };
}

function listing(relative: string, entries: ExplorerEntry[], truncated = false): ExplorerListing {
  return { dir: relative ? `${ROOT}/${relative}` : ROOT, relative, entries, truncated };
}

function paneState(patch: Partial<ExplorerPaneState>): ExplorerPaneState {
  return {
    workspaceId: "w1",
    root: ROOT,
    showHidden: false,
    followEditor: false,
    listings: {},
    loading: {},
    errors: {},
    range: null,
    changesOnly: false,
    changes: { kind: "idle" },
    sync: { kind: "idle" },
    changeCollapsed: [],
    ...patch,
  };
}

const seedWith =
  (
    state: ExplorerPaneState | undefined,
    held: { view: ExplorerView; restoredAt?: number } | null,
  ) =>
  () => {
    seedStore(useExplorerState, { panes: state ? { [PANE.id]: state } : {} });
    seedClientState({
      views: held
        ? {
            [PANE.id]: {
              view: { ...held.view },
              ...(held.restoredAt !== undefined ? { restoredAt: held.restoredAt } : {}),
            },
          }
        : {},
    });
  };

const seed = (state: ExplorerPaneState | undefined, view?: ExplorerView) =>
  seedWith(state, view ? { view } : null);

const seedRestored = (state: ExplorerPaneState, view: ExplorerView) => () =>
  seedWith(state, { view, restoredAt: Date.now() })();

const render = () => <ExplorerPane pane={PANE} />;

function link(relative: string, kind: ExplorerEntryKind, target: string | null): ExplorerEntry {
  return { ...entry(relative, kind), target };
}

const TREE = {
  "": listing("", [
    entry("docs", "dir"),
    entry("packages", "dir"),
    link("link-to-docs", "symlink-dir", `${ROOT}/docs`),
    entry("README.md", "file"),
    link("latest.log", "symlink-file", `${ROOT}/logs/latest.log`),
    link("gone", "symlink-broken", null),
  ]),
  packages: listing("packages", [entry("packages/apps", "dir"), entry("packages/sdk.ts", "file")]),
  "link-to-docs": listing("link-to-docs", [entry("link-to-docs/guide.md", "file")]),
};

export const explorerCssHooks: readonly CssHooksScenario[] = [
  {
    kind: "pane",
    name: "explorer",
    title: "Workspace unavailable",
    about: "The pane's workspace no longer exists.",
    seed: () => seedClientState({ workspaces: [] }),
    render,
  },
  {
    kind: "pane",
    name: "explorer",
    title: "Before the first listing",
    about: "The pane has no state until it is activated.",
    seed: seed(undefined),
    render,
  },
  {
    kind: "pane",
    name: "explorer",
    title: "Loading a directory",
    seed: seed(paneState({ loading: { "": true } })),
    render,
  },
  {
    kind: "pane",
    name: "explorer",
    title: "Git fetch status",
    about:
      "The toolbar shows the branch and its divergence. `data-state` is ready, no-upstream, warning, detached or error; a warning keeps the stale counts and names the fetch error in the title.",
    seed: seed(
      paneState({
        listings: TREE,
        sync: {
          kind: "ready",
          status: {
            repo: true,
            branch: "main",
            upstream: "origin/main",
            ahead: 2,
            behind: 1,
            fetchedAt: Date.now() - 90_000,
            error: null,
          },
        },
      }),
    ),
    render,
  },
  {
    kind: "pane",
    name: "explorer",
    title: "Git fetch warning",
    about: "A failed fetch keeps the last counts and marks the row with a warning icon.",
    seed: seed(
      paneState({
        listings: TREE,
        sync: {
          kind: "ready",
          status: {
            repo: true,
            branch: "main",
            upstream: "origin/main",
            ahead: 0,
            behind: 0,
            fetchedAt: Date.now() - 3_600_000,
            error: "fatal: could not read from remote repository",
          },
        },
      }),
    ),
    render,
  },
  {
    kind: "pane",
    name: "explorer",
    title: "Git branch with no upstream",
    about: "A branch with no upstream shows its name only.",
    seed: seed(
      paneState({
        listings: TREE,
        sync: {
          kind: "ready",
          status: {
            repo: true,
            branch: "feature",
            upstream: null,
            ahead: null,
            behind: null,
            fetchedAt: null,
            error: null,
          },
        },
      }),
    ),
    render,
  },
  {
    kind: "pane",
    name: "explorer",
    title: "Git fetch status error",
    about: "Reading the branch itself failed, so the toolbar shows the warning icon alone.",
    seed: seed(
      paneState({ listings: TREE, sync: { kind: "error", message: "git status failed" } }),
    ),
    render,
  },
  {
    kind: "pane",
    name: "explorer",
    title: "Tree",
    about:
      "`data-kind` is file, dir, symlink-file, symlink-dir or symlink-broken. A row inside a directory carries " +
      "`explorer-indent` with a `--explorer-depth` variable; `aria-selected` marks the roving-focus row. " +
      "Directories, including symlinked ones, show the collapse-level button in `explorer-trailing`.",
    seed: seed(paneState({ listings: TREE, loading: { "packages/apps": true } }), {
      expanded: ["", "packages", "link-to-docs"],
      focus: "packages/sdk.ts",
    }),
    render,
  },
  {
    kind: "pane",
    name: "explorer",
    title: "Following the editor file",
    about:
      "The header's follow switch is pressed; the editor's file is revealed " +
      "and marked `aria-selected` without taking keyboard focus.",
    seed: seed(paneState({ followEditor: true, listings: TREE }), {
      expanded: ["", "packages"],
      focus: "packages/sdk.ts",
    }),
    render,
  },
  {
    kind: "pane",
    name: "explorer",
    title: "Restored row",
    about:
      "A restore (the navigator going back) put the focus here: the focused row carries " +
      '`data-restored="true"` for about a second and a half, then the attribute is `false`.',
    seed: seedRestored(paneState({ listings: TREE }), {
      expanded: ["", "packages"],
      focus: "packages/sdk.ts",
    }),
    render,
  },
  {
    kind: "pane",
    name: "explorer",
    title: "Truncated listing and a failed directory",
    about:
      "A listing is capped; a directory that fails to read shows its message with a retry button.",
    seed: seed(
      paneState({
        listings: { "": listing("", [entry("docs", "dir"), entry("a.ts", "file")], true) },
        errors: { docs: "permission denied" },
      }),
      { expanded: ["", "docs"], focus: null },
    ),
    render,
  },
  {
    kind: "pane",
    name: "explorer",
    title: "Changed files only",
    about:
      "`explorer-change` carries `data-status`: modified, added, deleted, untracked or conflict.",
    seed: seed(
      paneState({
        changesOnly: true,
        changes: {
          kind: "ready",
          repo: true,
          truncated: false,
          changes: [
            { path: "src/a.ts", status: "modified" },
            { path: "src/b.ts", status: "added" },
            { path: "src/c.ts", status: "deleted" },
            { path: "notes.md", status: "untracked" },
            { path: "src/d.ts", status: "conflict" },
          ],
        },
      }),
    ),
    render,
  },
  {
    kind: "pane",
    name: "explorer",
    title: "Loading changed files",
    seed: seed(paneState({ changesOnly: true, changes: { kind: "loading" } })),
    render,
  },
  {
    kind: "pane",
    name: "explorer",
    title: "Changed files failed",
    seed: seed(
      paneState({ changesOnly: true, changes: { kind: "error", message: "git status failed" } }),
    ),
    render,
  },
  {
    kind: "pane",
    name: "explorer",
    title: "Not a git repository",
    seed: seed(
      paneState({
        changesOnly: true,
        changes: { kind: "ready", repo: false, truncated: false, changes: [] },
      }),
    ),
    render,
  },
  {
    kind: "pane",
    name: "explorer",
    title: "Changes in a git range",
    about:
      "`explorer-range` shows the revision range the pane lists. The header offers a button that leaves it, and no changes switch while a range is set.",
    seed: seed(
      paneState({
        range: RANGE,
        changesOnly: true,
        changes: {
          kind: "ready",
          repo: true,
          truncated: false,
          changes: [
            { path: "src/a.ts", status: "modified" },
            { path: "src/b.ts", status: "added" },
          ],
        },
      }),
    ),
    render: () => <ExplorerPane pane={{ ...PANE, config: { range: RANGE } }} />,
  },
  {
    kind: "pane",
    name: "explorer",
    title: "No changes",
    seed: seed(
      paneState({
        changesOnly: true,
        changes: { kind: "ready", repo: true, truncated: false, changes: [] },
      }),
    ),
    render,
  },
];
