import { parsePaneConfig } from "@pane-ade/sdk";
import {
  type Pane,
  trpcSend,
  useClientState,
  useFileWorkspaceId,
  useRestoreFlash,
} from "@pane-ade/ui";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from "react";
import {
  EXPLORER_DEFAULT_CONFIG,
  type ExplorerChangeStatus,
  type ExplorerEntry,
  explorerConfigSchema,
  explorerPaneDefinition,
  isExpandableKind,
} from "../shared/index.ts";
import { navigationIntent } from "./navigation.ts";
import { openExplorerEntry } from "./open-entry.ts";
import { buildChangeRows, buildRows, type ExplorerRow, isEntryRow } from "./rows.ts";
import {
  type ExplorerChanges,
  type ExplorerPaneState,
  type ExplorerSync,
  useExplorerState,
} from "./state.ts";
import { useReviewedFile } from "./useReviewedFile.ts";
import { readExplorerView, useExplorerView, writeExplorerView } from "./view.ts";

/** The folder a pane is named for: a rooted pane is named for its folder, a workspace pane for its workspace. */
export function shownWorkspace(
  workspace: { name: string; path: string } | undefined,
  wantedRoot: string | undefined,
): { name: string; path: string } | undefined {
  if (workspace === undefined) return undefined;
  if (wantedRoot === undefined) return workspace;
  return { name: wantedRoot.split("/").filter(Boolean).pop() ?? "/", path: wantedRoot };
}

interface ExplorerFlags {
  range: string | undefined;
  changesOnly: boolean;
  followEditor: boolean;
  showHidden: boolean;
}

/** The range and toggles a pane shows; before the pane loads they take their defaults. */
export function explorerFlags(state: ExplorerPaneState | undefined): ExplorerFlags {
  return {
    range: state?.range ?? undefined,
    changesOnly: state?.changesOnly ?? false,
    followEditor: state?.followEditor ?? true,
    showHidden: state?.showHidden ?? false,
  };
}

export interface ExplorerPaneModel {
  workspace: { name: string; path: string } | undefined;
  ready: boolean;
  range: string | undefined;
  changesOnly: boolean;
  followEditor: boolean;
  showHidden: boolean;
  changes: ExplorerChanges;
  sync: ExplorerSync;
  rows: ExplorerRow[];
  activeRelative: string | null;
  restored: boolean;
  firstRelative: string | null;
  folderRelatives: string[];
  changeStatus: ReadonlyMap<string, ExplorerChangeStatus>;
  isDirExpanded(relative: string): boolean;
  setRowRef(relative: string, node: HTMLDivElement | null): void;
  onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void;
  onActivate(entry: ExplorerEntry): void;
  onFocusRow(relative: string): void;
  onRefresh(): void;
  onToggleChanges(): void;
  onClearRange(): void;
  onToggleFollow(): void;
  onToggleHidden(): void;
  onReload(relative: string): void;
  onCollapseToDepth(relative: string, depth: number): void;
}

// @unit explorer.pane-model Own the tree, focus and change-mode state of one explorer pane
// Rows are derived from the store during render. The hook keeps the
// row refs for the roving focus and a marker so a follow-editor reveal
// scrolls the row into view without taking keyboard focus. Clicking a
// directory toggles it, clicking a file retargets the focused editor pane,
// and arrow keys move the roving focus over the visible rows.
export function useExplorerPane(pane: Pane): ExplorerPaneModel {
  const paneConfig = parsePaneConfig(explorerPaneDefinition, pane.config);
  const paneWorkspaceId = useFileWorkspaceId(pane);
  const workspaceId = paneConfig.workspaceId ?? paneWorkspaceId;
  const workspace = useClientState((s) => s.workspaces.find((w) => w.id === workspaceId));
  // The effect below reads the path, not the object: the list is replaced on every update, and
  // a new object for the same folder must not reload the tree.
  const workspacePath = workspace?.path;
  const workspaceKnown = workspacePath !== undefined;
  const state = useExplorerState((s) => s.panes[pane.id]);
  const explorerConfig = useClientState((s) => s.config?.sections.explorer);
  const previousConfig = useRef(explorerConfig);
  const parsedConfig = explorerConfigSchema.safeParse(explorerConfig);
  const fetchSeconds = parsedConfig.success
    ? parsedConfig.data.fetchSeconds
    : EXPLORER_DEFAULT_CONFIG.fetchSeconds;
  const changesPollSeconds = parsedConfig.success
    ? parsedConfig.data.changesPollSeconds
    : EXPLORER_DEFAULT_CONFIG.changesPollSeconds;
  const hidden = parsedConfig.success ? parsedConfig.data.hidden : EXPLORER_DEFAULT_CONFIG.hidden;
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  // NOTE: The config asks for a range; the store holds the one the rows were loaded for. Everything
  // the pane shows or opens uses the store's, so the two can never disagree on screen.
  const wantedRange = paneConfig.range ?? null;
  // A link opened this pane on a folder: the tree starts there, not at the workspace folder.
  // The config stores an unset root as null; undefined is the absence value everywhere else.
  const wantedRoot = paneConfig.root ?? undefined;

  // @unit explorer.load-on-open Load the tree when the pane, its workspace or its range changes
  useEffect(() => {
    // @call explorer.activate-pane Start the tree at the workspace root
    if (workspaceKnown && workspaceId !== null) {
      useExplorerState
        .getState()
        .activate(pane.id, workspaceId, wantedRoot ?? workspacePath, wantedRange);
    }
  }, [pane.id, workspaceKnown, workspaceId, workspacePath, wantedRoot, wantedRange]);

  // @unit explorer.refresh-on-config Reload when the explorer config changes
  useEffect(() => {
    if (previousConfig.current === explorerConfig) return;
    previousConfig.current = explorerConfig;
    // @call explorer.refresh-pane Reload with the new ignore rules
    useExplorerState.getState().refresh(pane.id);
  }, [explorerConfig, pane.id]);

  // @unit explorer.refresh-on-window-focus Reload when the window regains focus
  useEffect(() => {
    // @call explorer.refresh-pane Reload the tree
    // @call explorer.load-sync Read the branch status again
    const onFocus = (): void => {
      useExplorerState.getState().refresh(pane.id);
      useExplorerState.getState().loadSync(pane.id, { fetch: fetchSeconds > 0 });
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [pane.id, fetchSeconds]);

  // @call explorer.use-view Read the open folders and the focused row
  const view = useExplorerView(pane.id);
  // @call ui.use-restore-flash Mark the row a restore landed on for a moment
  const restored = useRestoreFlash(pane.id);
  const ready = state !== undefined;

  // @unit explorer.poll-status Poll the branch status while the pane is open
  // The server fetches at most once a minute per repository, so several open
  // panes and workspaces share one fetch. A zero interval reads the refs once
  // and stops polling.
  useEffect(() => {
    if (!ready) return;
    // @call explorer.load-sync Read the branch status
    useExplorerState.getState().loadSync(pane.id, { fetch: fetchSeconds > 0 });
    if (fetchSeconds <= 0) return;
    const timer = setInterval(
      () => useExplorerState.getState().loadSync(pane.id, { fetch: true }),
      fetchSeconds * 1000,
    );
    return () => clearInterval(timer);
  }, [ready, pane.id, fetchSeconds]);

  // @unit explorer.poll-changes Poll the changed files while changes mode is on
  // The folder watcher sees only the folders it was given, and nothing watches .git, so an
  // edit in a folder with no changes yet, a new file, or a commit would leave the list stale.
  const pollingChanges = state?.changesOnly === true;
  useEffect(() => {
    if (!pollingChanges || changesPollSeconds <= 0) return;
    const timer = setInterval(() => {
      // @call explorer.refresh-pane Fetch the changed files again
      if (document.visibilityState !== "hidden") useExplorerState.getState().refresh(pane.id);
    }, changesPollSeconds * 1000);
    return () => clearInterval(timer);
  }, [pollingChanges, pane.id, changesPollSeconds]);

  // @unit explorer.sync-on-view Fetch the folders the view opened from outside the pane
  useEffect(() => {
    // @call explorer.sync-view Load and watch the folders the view expands
    if (ready) useExplorerState.getState().sync(pane.id, view.expanded);
  }, [ready, view.expanded, pane.id]);

  const { range, changesOnly, followEditor, showHidden } = explorerFlags(state);
  const focusRelative = view.focus;
  const changes = state?.changes ?? null;
  // NOTE: Focus moves re-render this hook; building the map costs one pass over every changed file.
  const changeStatus = useMemo(() => {
    const statuses = new Map<string, ExplorerChangeStatus>();
    const loaded = changes?.kind === "ready" ? changes.changes : [];
    for (const change of loaded) statuses.set(change.path, change.status);
    return statuses;
  }, [changes]);
  // @call explorer.build-change-rows Flatten the changed files into folders
  // @call explorer.build-rows Flatten the expanded tree into rows
  const rows = state
    ? changesOnly
      ? buildChangeRows(state, hidden)
      : buildRows(state, view.expanded)
    : [];
  const folderRelatives = rows
    .filter(isEntryRow)
    .filter((row) => isExpandableKind(row.entry.kind))
    .map((row) => row.entry.relative);
  const firstRelative = rows.find(isEntryRow)?.entry.relative ?? null;

  const dirExpanded = (relative: string): boolean => {
    if (!state) return false;
    return changesOnly
      ? !state.changeCollapsed.includes(relative)
      : view.expanded.includes(relative);
  };

  // @unit explorer.toggle-row-dir Expand or collapse a folder in the current mode
  const toggleDir = (relative: string): void => {
    const store = useExplorerState.getState();
    if (changesOnly) {
      // @call explorer.toggle-change-dir Toggle a changed-files folder
      store.toggleChangeDir(pane.id, relative);
    } else {
      // @call explorer.toggle-dir Toggle a folder
      store.toggleDir(pane.id, relative);
    }
  };

  const activeRelative =
    focusRelative !== null &&
    rows.some((row) => isEntryRow(row) && row.entry.relative === focusRelative)
      ? focusRelative
      : null;
  const root = state?.root;
  const focusedFilePath = useClientState((s) => {
    const config = s.panes.find((p) => p.id === s.focusedPaneId)?.config;
    const path =
      typeof config === "object" && config !== null && "path" in config ? config.path : undefined;
    return typeof path === "string" ? path : null;
  });
  const revealOnly = useRef(false);
  // @call explorer.reviewed-file Read the file a review of this range is scrolled to
  const reviewedFile = useReviewedFile(
    changesOnly && state && range !== undefined
      ? {
          workspaceId: state.workspaceId,
          ...(wantedRoot !== undefined ? { root: wantedRoot } : {}),
          range,
        }
      : undefined,
  );
  // @unit explorer.follow-review Highlight the file a review of the same range is scrolled to
  // A click on another row stays until the reader scrolls the review column again.
  useEffect(() => {
    if (reviewedFile === undefined || readExplorerView(pane.id).focus === reviewedFile) return;
    revealOnly.current = true;
    // @call explorer.write-view Move the focused row to the file the review shows
    writeExplorerView(pane.id, { focus: reviewedFile });
  }, [reviewedFile, pane.id]);
  // @unit explorer.follow-editor Reveal the focused editor's file in the tree
  useEffect(() => {
    if (!followEditor || changesOnly || !root || !focusedFilePath) return;
    if (!focusedFilePath.startsWith(`${root}/`)) return;
    revealOnly.current = true;
    // @call explorer.reveal-file Expand the file's folders and focus it
    useExplorerState.getState().reveal(pane.id, focusedFilePath.slice(root.length + 1));
  }, [followEditor, changesOnly, root, focusedFilePath, pane.id]);
  // @unit explorer.focus-active-row Focus the active row, or only scroll to it when following
  useEffect(() => {
    if (activeRelative === null) return;
    const node = rowRefs.current.get(activeRelative);
    if (revealOnly.current) {
      revealOnly.current = false;
      node?.scrollIntoView?.({ block: "nearest" });
      return;
    }
    node?.focus();
  }, [activeRelative]);

  // @unit explorer.activate-row Click or press Enter on a row
  const activate = (entry: ExplorerEntry): void => {
    // @call explorer.set-focus Focus the row
    useExplorerState.getState().setFocus(pane.id, entry.relative);
    if (isExpandableKind(entry.kind)) {
      // @call explorer.toggle-row-dir Expand or collapse the folder
      toggleDir(entry.relative);
      return;
    }
    if (changesOnly && state && changeStatus.has(entry.relative)) {
      // @call explorer.open-entry Open the changed file as a diff
      openExplorerEntry(entry, {
        diff: {
          workspaceId: state.workspaceId,
          ...(wantedRoot !== undefined ? { root: wantedRoot } : {}),
          path: entry.relative,
          ...(range !== undefined ? { range } : {}),
        },
      });
      return;
    }
    // @call explorer.open-entry Open the file in the editor
    openExplorerEntry(entry);
  };

  // @unit explorer.key-down Move through, expand or open rows with the keyboard
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    // @call explorer.navigation Decide what the key does
    const intent = navigationIntent({
      rows,
      active: activeRelative,
      key: event.key,
      isExpanded: dirExpanded,
    });
    if (!intent) return;
    event.preventDefault();
    if (intent.type === "focus") {
      // @call explorer.set-focus Move the focus
      useExplorerState.getState().setFocus(pane.id, intent.relative);
      return;
    }
    if (intent.type === "toggle") {
      // @call explorer.toggle-row-dir Expand or collapse the folder
      toggleDir(intent.relative);
      return;
    }
    if (intent.type === "activate") {
      const entry = rows
        .filter(isEntryRow)
        .find((row) => row.entry.relative === intent.relative)?.entry;
      // @call explorer.activate-row Open the row
      if (entry) activate(entry);
    }
  };

  // NOTE: Stable identity so the row ref callbacks do not detach and reattach on every render.
  const setRowRef = useCallback((relative: string, node: HTMLDivElement | null): void => {
    if (node) rowRefs.current.set(relative, node);
    else rowRefs.current.delete(relative);
  }, []);

  return {
    // A rooted pane is named for its folder, the way a workspace pane is named for its workspace.
    workspace: shownWorkspace(workspace, wantedRoot),
    ready: state !== undefined,
    range,
    changesOnly,
    followEditor,
    showHidden,
    changes: changes ?? { kind: "idle" },
    sync: state?.sync ?? { kind: "idle" },
    rows,
    activeRelative,
    restored,
    firstRelative,
    folderRelatives,
    changeStatus,
    isDirExpanded: dirExpanded,
    setRowRef,
    onKeyDown,
    onActivate: activate,
    onFocusRow: (relative) => useExplorerState.getState().setFocus(pane.id, relative),
    onRefresh: () => useExplorerState.getState().refresh(pane.id),
    onToggleChanges: () => useExplorerState.getState().toggleChanges(pane.id),
    onClearRange: () => {
      // @call ui.trpc-send Drop the range from the pane's config
      trpcSend("pane.update", { paneId: pane.id, config: {} });
    },
    onToggleFollow: () => useExplorerState.getState().toggleFollow(pane.id),
    onToggleHidden: () => useExplorerState.getState().toggleHidden(pane.id),
    onReload: (relative) => useExplorerState.getState().reload(pane.id, relative),
    onCollapseToDepth: (relative, depth) =>
      useExplorerState.getState().collapseToDepth(pane.id, relative, depth),
  };
}
