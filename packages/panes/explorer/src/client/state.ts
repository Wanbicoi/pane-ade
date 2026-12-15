import type { GitSyncStatus } from "@pane-ade/contracts/git";
import { errorMessage, resolveWirePath } from "@pane-ade/sdk";
import { create } from "zustand";
import type { ExplorerChange, ExplorerListing } from "../shared/index.ts";
import { fetchGitChanges, fetchGitStatus, listDirectory, watchPane } from "./api.ts";
import { changeCollapsedToDepth, expandedToDepth } from "./collapse.ts";
import { readExplorerView, writeExplorerView } from "./view.ts";

export type ExplorerChanges =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; changes: ExplorerChange[]; repo: boolean; truncated: boolean };

export type ExplorerSync =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; status: GitSyncStatus };

export interface ExplorerPaneState {
  workspaceId: string;
  root: string;
  showHidden: boolean;
  followEditor: boolean;
  listings: Record<string, ExplorerListing | undefined>;
  loading: Record<string, boolean | undefined>;
  errors: Record<string, string | null | undefined>;
  range: string | null;
  changesOnly: boolean;
  changes: ExplorerChanges;
  sync: ExplorerSync;
  changeCollapsed: string[];
}

interface ExplorerStore {
  panes: Record<string, ExplorerPaneState | undefined>;
  activate(paneId: string, workspaceId: string, root: string, range: string | null): void;
  drop(paneId: string): void;
  toggleDir(paneId: string, relative: string): void;
  collapseToDepth(paneId: string, relative: string, depth: number): void;
  toggleHidden(paneId: string): void;
  toggleFollow(paneId: string): void;
  sync(paneId: string, expanded: readonly string[]): void;
  reveal(paneId: string, relative: string): void;
  toggleChanges(paneId: string): void;
  toggleChangeDir(paneId: string, relative: string): void;
  loadSync(paneId: string, options: { fetch: boolean }): void;
  refresh(paneId: string): void;
  reload(paneId: string, relative: string): void;
  setFocus(paneId: string, relative: string): void;
  changed(workspaceId: string, root: string, paths: readonly string[]): void;
  rewatchAll(): void;
}

function newPane(workspaceId: string, root: string, range: string | null): ExplorerPaneState {
  return {
    workspaceId,
    root,
    showHidden: false,
    followEditor: true,
    listings: {},
    loading: {},
    errors: {},
    range,
    changesOnly: range !== null,
    changes: { kind: "idle" },
    sync: { kind: "idle" },
    changeCollapsed: [],
  };
}

// @unit explorer.guard-cycle Refuse a symlink that loops back onto a folder above it
// Every listing reports the canonical directory it read, so a symlinked folder
// whose real path is one of its own ancestors would expand forever; the walk
// stops at the first ancestor instead.
function cycleAncestor(
  listings: Record<string, ExplorerListing | undefined>,
  relative: string,
  real: string,
): string | null {
  const parts = relative.split("/").filter((part) => part !== "");
  for (let index = 0; index < parts.length; index += 1) {
    const ancestor = parts.slice(0, index).join("/");
    if (listings[ancestor]?.dir === real) return ancestor;
  }
  return null;
}

// @unit explorer.state Own the expanded tree state of every explorer pane
// Listings are cached per pane and workspace-relative path, reloaded
// only for expanded directories, and dropped when the pane goes away. The
// expanded set is client memory, so a reload starts at the workspace root.
// Change mode keeps its own collapsed set and lazily fetches git status.
// Revealing a file expands its ancestor directories and focuses its row.
export const useExplorerState = create<ExplorerStore>((set, get) => {
  const tokens = new Map<string, number>();

  const patch = (paneId: string, update: (pane: ExplorerPaneState) => ExplorerPaneState): void => {
    set((state) => {
      const pane = state.panes[paneId];
      if (!pane) return state;
      return { panes: { ...state.panes, [paneId]: update(pane) } };
    });
  };

  // @unit explorer.publish-watch Tell the server which folders this pane shows
  const publishWatch = (paneId: string): void => {
    const pane = get().panes[paneId];
    // @call explorer.watch-pane Publish the watched folders
    if (pane) watchPane(paneId, pane.workspaceId, pane.root, watchedPaths(paneId, pane));
  };

  const watchedPaths = (paneId: string, pane: ExplorerPaneState): readonly string[] => {
    if (!pane.changesOnly) return readExplorerView(paneId).expanded;
    const paths = new Set<string>([""]);
    const changes = pane.changes.kind === "ready" ? pane.changes.changes : [];
    for (const change of changes) {
      const parts = change.path.split("/");
      for (let index = 1; index < parts.length; index += 1) {
        paths.add(parts.slice(0, index).join("/"));
      }
    }
    return [...paths];
  };

  // @unit explorer.load-changes Fetch the git-changed files, keeping the last rows visible
  const loadChanges = (paneId: string): void => {
    const pane = get().panes[paneId];
    if (!pane) return;
    const key = `${paneId}\u0000changes`;
    const token = (tokens.get(key) ?? 0) + 1;
    tokens.set(key, token);
    // NOTE: A refetch keeps the previous rows visible; loading is only the no-data state.
    patch(paneId, (current) => ({
      ...current,
      changes: current.changes.kind === "ready" ? current.changes : { kind: "loading" },
    }));
    // @call explorer.git-changes-client Fetch the changed files
    fetchGitChanges(pane.workspaceId, pane.root, pane.range)
      .then((result) => {
        if (tokens.get(key) !== token) return;
        patch(paneId, (current) => ({
          ...current,
          changes: {
            kind: "ready",
            changes: result.changes,
            repo: result.repo,
            truncated: result.truncated,
          },
        }));
        // @call explorer.publish-watch Watch the folders of the changed files
        publishWatch(paneId);
      })
      .catch((error: unknown) => {
        if (tokens.get(key) !== token) return;
        patch(paneId, (current) => ({
          ...current,
          changes: { kind: "error", message: errorMessage(error) },
        }));
      });
  };

  // @unit explorer.load-directory Fetch one folder listing, ignoring stale answers
  const load = (paneId: string, relative: string): void => {
    const pane = get().panes[paneId];
    if (!pane) return;
    const key = `${paneId}\u0000${relative}`;
    const token = (tokens.get(key) ?? 0) + 1;
    tokens.set(key, token);
    patch(paneId, (current) => ({
      ...current,
      loading: { ...current.loading, [relative]: true },
      errors: { ...current.errors, [relative]: null },
    }));
    // @call explorer.list-directory-client List the folder
    listDirectory(pane.workspaceId, pane.root, resolveWirePath(pane.root, relative), {
      relative,
      showHidden: pane.showHidden,
    })
      .then((listing) => {
        if (tokens.get(key) !== token) return;
        // @call explorer.guard-cycle Refuse a link that loops back onto an ancestor
        const ancestor = cycleAncestor(get().panes[paneId]?.listings ?? {}, relative, listing.dir);
        if (ancestor !== null) {
          patch(paneId, (current) => ({
            ...current,
            loading: { ...current.loading, [relative]: false },
            errors: {
              ...current.errors,
              [relative]: `symlink cycle: this folder links back to ${ancestor === "" ? "the workspace root" : ancestor}`,
            },
          }));
          return;
        }
        patch(paneId, (current) => ({
          ...current,
          listings: { ...current.listings, [relative]: listing },
          loading: { ...current.loading, [relative]: false },
        }));
      })
      .catch((error) => {
        if (tokens.get(key) !== token) return;
        patch(paneId, (current) => ({
          ...current,
          loading: { ...current.loading, [relative]: false },
          errors: { ...current.errors, [relative]: errorMessage(error) },
        }));
      });
  };

  // @unit explorer.load-sync Fetch and read the branch status, ignoring stale answers
  // A refetch keeps the last counts visible; only a pane with no answer shows
  // loading. A failed fetch comes back inside the status, so replacing the
  // request state is enough; a failed status read shows the error icon.
  const loadSync = (paneId: string, options: { fetch: boolean }): void => {
    const pane = get().panes[paneId];
    if (!pane) return;
    const key = `${paneId}\u0000sync`;
    const token = (tokens.get(key) ?? 0) + 1;
    tokens.set(key, token);
    patch(paneId, (current) => ({
      ...current,
      sync: current.sync.kind === "ready" ? current.sync : { kind: "loading" },
    }));
    // @call explorer.git-status-client Fetch the branch and its divergence
    fetchGitStatus(pane.workspaceId, pane.root, options)
      .then((status) => {
        if (tokens.get(key) !== token) return;
        patch(paneId, (current) => ({ ...current, sync: { kind: "ready", status } }));
      })
      .catch((error: unknown) => {
        if (tokens.get(key) !== token) return;
        patch(paneId, (current) => ({
          ...current,
          sync: { kind: "error", message: errorMessage(error) },
        }));
      });
  };

  return {
    panes: {},

    // @unit explorer.activate-pane Start a pane's tree at the workspace root
    activate(paneId, workspaceId, root, range) {
      const existing = get().panes[paneId];
      if (existing && existing.workspaceId === workspaceId && existing.root === root) {
        // NOTE: A new range shows other files, so the old rows go; clearing it keeps the mode it left.
        if (existing.range !== range) {
          patch(paneId, (current) => ({
            ...current,
            range,
            changesOnly: range !== null ? true : current.changesOnly,
            changes: { kind: "idle" },
          }));
          writeExplorerView(paneId, { focus: null });
        }
        // A folder that failed stays failed until the user retries it or the pane refreshes, so a
        // workspace update never turns one missing folder into a request per update.
        // @call explorer.load-directory Reload the expanded folders
        for (const relative of readExplorerView(paneId).expanded) {
          if (!existing.errors[relative]) load(paneId, relative);
        }
        // The watched folders follow the changed files, and loadChanges re-publishes them once
        // the new list arrives, so a range that turns change mode on needs no publish here.
        // @call explorer.load-changes Reload the changed files
        if (get().panes[paneId]?.changesOnly) loadChanges(paneId);
        return;
      }
      set((state) => ({
        panes: { ...state.panes, [paneId]: newPane(workspaceId, root, range) },
      }));
      // @call explorer.publish-watch Watch the root
      publishWatch(paneId);
      // @call explorer.load-sync Read the branch of the new workspace or root at once
      loadSync(paneId, { fetch: false });
      // @call explorer.load-directory Fetch the root listing
      load(paneId, "");
      // @call explorer.load-changes Fetch the changed files of a range at once
      if (range !== null) loadChanges(paneId);
    },

    // @unit explorer.drop-pane Forget a closed pane's tree
    drop(paneId) {
      for (const key of tokens.keys()) {
        if (key.startsWith(`${paneId}\u0000`)) tokens.delete(key);
      }
      set((state) => {
        const panes = { ...state.panes };
        delete panes[paneId];
        return { panes };
      });
    },

    // @unit explorer.toggle-dir Expand or collapse a folder
    toggleDir(paneId, relative) {
      const pane = get().panes[paneId];
      if (!pane) return;
      const view = readExplorerView(paneId);
      const wasExpanded = view.expanded.includes(relative);
      const expanded = wasExpanded
        ? view.expanded.filter((path) => path !== relative && !path.startsWith(`${relative}/`))
        : [...view.expanded, relative];
      const focus =
        wasExpanded &&
        view.focus !== null &&
        relative !== "" &&
        view.focus.startsWith(`${relative}/`)
          ? relative
          : view.focus;
      writeExplorerView(paneId, { expanded, focus });
      // @call explorer.publish-watch Watch the expanded folders
      publishWatch(paneId);
      // @call explorer.load-directory Fetch a newly expanded folder
      if (!wasExpanded) load(paneId, relative);
    },

    // @unit explorer.collapse-to-depth Collapse every folder below a level
    collapseToDepth(paneId, relative, depth) {
      const pane = get().panes[paneId];
      if (!pane) return;
      if (pane.changesOnly) {
        // @call explorer.change-collapse-depth Collapse the changed-file folders
        patch(paneId, (current) => ({
          ...current,
          changeCollapsed: changeCollapsedToDepth(
            (current.changes.kind === "ready" ? current.changes.changes : []).map(
              (change) => change.path,
            ),
            depth,
          ),
        }));
        writeExplorerView(paneId, { focus: relative });
        return;
      }
      // @call explorer.collapse-depth Collapse the expanded folders
      writeExplorerView(paneId, {
        expanded: expandedToDepth(readExplorerView(paneId).expanded, depth),
        focus: relative,
      });
      // @call explorer.publish-watch Watch the remaining folders
      publishWatch(paneId);
    },

    // @unit explorer.toggle-hidden Show or hide dot files
    toggleHidden(paneId) {
      const pane = get().panes[paneId];
      if (!pane) return;
      patch(paneId, (current) => ({
        ...current,
        showHidden: !current.showHidden,
        listings: {},
        loading: {},
        errors: {},
      }));
      writeExplorerView(paneId, { focus: null });
      // @call explorer.load-directory Refetch the expanded folders
      for (const relative of readExplorerView(paneId).expanded) load(paneId, relative);
    },

    // @unit explorer.toggle-follow Follow the focused editor's file in the tree
    toggleFollow(paneId) {
      patch(paneId, (current) => ({ ...current, followEditor: !current.followEditor }));
    },

    // @unit explorer.reveal-file Expand a file's folders and focus its row
    reveal(paneId, relative) {
      const pane = get().panes[paneId];
      if (!pane) return;
      const parts = relative.split("/");
      const view = readExplorerView(paneId);
      const missing: string[] = [];
      for (let index = 0; index < parts.length; index += 1) {
        const dir = parts.slice(0, index).join("/");
        if (!view.expanded.includes(dir)) missing.push(dir);
      }
      if (missing.length === 0 && view.focus === relative) return;
      writeExplorerView(paneId, { expanded: [...view.expanded, ...missing], focus: relative });
      // @call explorer.publish-watch Watch the newly expanded folders
      if (missing.length > 0) publishWatch(paneId);
      // @call explorer.load-directory Fetch the newly expanded folders
      for (const dir of missing) load(paneId, dir);
    },

    // @unit explorer.toggle-changes Switch between the whole tree and the git-changed files
    toggleChanges(paneId) {
      const pane = get().panes[paneId];
      // NOTE: A range is a list of changes by definition; leaving the mode means leaving the range.
      if (!pane || pane.range !== null) return;
      const changesOnly = !pane.changesOnly;
      patch(paneId, (current) => ({ ...current, changesOnly }));
      writeExplorerView(paneId, { focus: null });
      // @call explorer.publish-watch Watch the folders for the new mode
      publishWatch(paneId);
      if (!changesOnly) {
        // @call explorer.load-directory Refetch the expanded folders
        for (const relative of readExplorerView(paneId).expanded) load(paneId, relative);
        return;
      }
      // @call explorer.load-changes Fetch the changed files
      loadChanges(paneId);
    },

    // @unit explorer.toggle-change-dir Expand or collapse a folder in change mode
    toggleChangeDir(paneId, relative) {
      patch(paneId, (current) => ({
        ...current,
        changeCollapsed: current.changeCollapsed.includes(relative)
          ? current.changeCollapsed.filter(
              (path) => path !== relative && !path.startsWith(`${relative}/`),
            )
          : [...current.changeCollapsed, relative],
      }));
    },

    // @call explorer.load-sync Read the branch status
    loadSync,

    // @unit explorer.refresh-pane Reload what the pane shows
    refresh(paneId) {
      const pane = get().panes[paneId];
      if (!pane) return;
      if (pane.changesOnly) {
        // @call explorer.load-changes Fetch the changed files
        loadChanges(paneId);
        return;
      }
      // @call explorer.load-directory Refetch the expanded folders
      for (const relative of readExplorerView(paneId).expanded) load(paneId, relative);
    },

    // @unit explorer.reload-dir Retry loading one folder
    reload(paneId, relative) {
      // @call explorer.load-directory Fetch the folder again
      load(paneId, relative);
    },

    // @unit explorer.set-focus Move the roving focus to a row
    setFocus(paneId, relative) {
      writeExplorerView(paneId, { focus: relative });
    },

    // @unit explorer.sync-view Load and watch the folders the view expands
    // The view can change from outside the pane (a restore, another client, the
    // value the server kept across a reload), so the folders it opens may have
    // no listing yet.
    sync(paneId, expanded) {
      const pane = get().panes[paneId];
      if (!pane || pane.changesOnly) return;
      const missing = expanded.filter(
        (relative) => !pane.listings[relative] && !pane.loading[relative] && !pane.errors[relative],
      );
      if (missing.length === 0) return;
      // @call explorer.publish-watch Watch the folders the view opened
      publishWatch(paneId);
      // @call explorer.load-directory Fetch the folders the view opened
      for (const relative of missing) load(paneId, relative);
    },

    // @unit explorer.apply-changed Refetch the folders the watcher reported
    changed(workspaceId, root, paths) {
      const state = get();
      for (const [paneId, pane] of Object.entries(state.panes)) {
        if (!pane || pane.workspaceId !== workspaceId || pane.root !== root) continue;
        if (pane.changesOnly) {
          // @call explorer.load-changes Fetch the changed files again
          loadChanges(paneId);
          continue;
        }
        const { expanded } = readExplorerView(paneId);
        for (const path of paths) {
          if (!expanded.includes(path)) continue;
          if (!pane.listings[path] && !pane.loading[path] && !pane.errors[path]) continue;
          // @call explorer.load-directory Refetch the folder
          load(paneId, path);
        }
      }
    },

    // @unit explorer.rewatch-all Re-publish every pane's watched folders
    rewatchAll() {
      // @call explorer.publish-watch Publish the folders
      for (const paneId of Object.keys(get().panes)) publishWatch(paneId);
    },
  };
});
