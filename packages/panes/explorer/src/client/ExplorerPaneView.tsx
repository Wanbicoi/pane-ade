import { Button, Icon } from "@pane-ade/ui";
import { type CSSProperties, lazy, type ReactElement, type ReactNode, Suspense } from "react";
import {
  EXPLORER_MAX_CHANGES,
  EXPLORER_MAX_ENTRIES,
  type ExplorerChangeStatus,
  type ExplorerEntry,
  isDirectoryKind,
  isExpandableKind,
} from "../shared/index.ts";
import { hasExpandedSibling } from "./collapse.ts";
import type { ExplorerEntryRow, ExplorerRow } from "./rows.ts";
import type { ExplorerChanges, ExplorerSync } from "./state.ts";
import type { ExplorerPaneModel } from "./useExplorerPane.ts";

const INDENT = 12;

const FileTypeIcon = lazy(() =>
  import("./FileTypeIcon.tsx").then((module) => ({ default: module.FileTypeIcon })),
);

const CHANGE_BADGE: Record<ExplorerChangeStatus, string> = {
  modified: "M",
  added: "A",
  deleted: "D",
  untracked: "U",
  conflict: "!",
};

const CHANGE_TITLE: Record<ExplorerChangeStatus, string> = {
  modified: "modified",
  added: "added",
  deleted: "deleted",
  untracked: "untracked",
  conflict: "conflict",
};

interface ExplorerPaneViewProps {
  model: ExplorerPaneModel;
}

// @unit explorer.pane-view Render the explorer toolbar, tree and change rows for one model
export function ExplorerPaneView({ model }: ExplorerPaneViewProps): ReactElement {
  const renderRow = (row: ExplorerRow): ReactNode => {
    if (row.kind !== "entry") {
      return <RowNote key={`${row.kind}:${row.relative}`} row={row} onReload={model.onReload} />;
    }
    const { entry } = row;
    const canExpand = isExpandableKind(entry.kind);
    // @call explorer.has-expanded-sibling Offer collapse-level only when it helps
    const expanded = canExpand ? model.isDirExpanded(entry.relative) : false;
    const focused = model.activeRelative === entry.relative;
    return (
      <ExplorerTreeRow
        key={entry.relative}
        row={row}
        expanded={expanded}
        focused={focused}
        restored={focused && model.restored}
        tabbable={
          focused || (model.activeRelative === null && entry.relative === model.firstRelative)
        }
        status={model.changesOnly ? model.changeStatus.get(entry.relative) : undefined}
        showCollapseLevel={
          canExpand &&
          hasExpandedSibling(entry.relative, model.folderRelatives, model.isDirExpanded)
        }
        onActivate={model.onActivate}
        onFocusRow={model.onFocusRow}
        onCollapseToDepth={model.onCollapseToDepth}
        setRowRef={model.setRowRef}
      />
    );
  };

  return (
    <div data-pane-ade-slot="explorer-pane">
      {/* @call explorer.toolbar Render the branch status and the range */}
      <ExplorerToolbar model={model} />
      {model.workspace ? (
        <div
          data-pane-ade-slot="explorer-tree"
          role="tree"
          aria-label={
            model.changesOnly
              ? `${model.workspace.name} changed files`
              : `${model.workspace.name} explorer`
          }
          onKeyDown={model.onKeyDown}
        >
          {model.ready ? (
            model.changesOnly ? (
              <ChangeRows
                changes={model.changes}
                rows={model.rows}
                onRefresh={model.onRefresh}
                renderRow={renderRow}
              />
            ) : (
              model.rows.map(renderRow)
            )
          ) : (
            <div data-pane-ade-slot="explorer-note">loading…</div>
          )}
        </div>
      ) : (
        <div data-pane-ade-slot="explorer-state">workspace unavailable</div>
      )}
    </div>
  );
}

interface ExplorerToolbarProps {
  model: ExplorerPaneModel;
}

// @unit explorer.toolbar Render the branch status and the range the pane is limited to
// The title and the buttons are in the pane header.
function ExplorerToolbar({ model }: ExplorerToolbarProps) {
  return (
    <div data-pane-ade-slot="explorer-toolbar">
      {/* @call explorer.sync-status Show the branch and its divergence */}
      <SyncStatus sync={model.sync} />
      {model.range !== null ? (
        <span data-pane-ade-slot="explorer-range" title={`Files changed in ${model.range}`}>
          {model.range}
        </span>
      ) : null}
    </div>
  );
}

interface SyncStatusProps {
  sync: ExplorerSync;
}

function fetchedAgo(at: number | null): string {
  if (at === null) return "never fetched";
  const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (seconds < 60) return `fetched ${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `fetched ${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `fetched ${hours}h ago`;
  return `fetched ${Math.round(hours / 24)}d ago`;
}

// @unit explorer.sync-status Show the branch and its divergence
// The toolbar stays quiet outside a repository and before the first answer.
// A failed fetch keeps the stale counts and swaps the icon for a warning; the
// tooltip names the error and when the refs were last fetched.
function SyncStatus({ sync }: SyncStatusProps): ReactNode {
  if (sync.kind === "error") {
    return (
      <span
        data-pane-ade-slot="explorer-sync"
        data-state="error"
        title={sync.message}
        aria-label={sync.message}
        role="status"
      >
        <Icon name="triangle-alert" />
      </span>
    );
  }
  if (sync.kind !== "ready" || !sync.status.repo) return null;
  const { status } = sync;
  const fetched = fetchedAgo(status.fetchedAt);
  if (status.branch === null) {
    const title = `detached HEAD · ${fetched}`;
    return (
      <span data-pane-ade-slot="explorer-sync" data-state="detached" title={title}>
        <Icon name="git-branch" />
        <span>detached</span>
      </span>
    );
  }
  const hasUpstream = status.upstream !== null && status.ahead !== null && status.behind !== null;
  const state = status.error ? "warning" : hasUpstream ? "ready" : "no-upstream";
  const divergence = hasUpstream ? ` ↑${status.ahead} ↓${status.behind}` : "";
  const title = [
    hasUpstream
      ? `${status.branch} → ${status.upstream}${divergence}`
      : `${status.branch} · no upstream`,
    fetched,
    ...(status.error ? [`fetch failed: ${status.error}`] : []),
  ].join(" · ");
  return (
    <span data-pane-ade-slot="explorer-sync" data-state={state} title={title}>
      <Icon name={status.error ? "triangle-alert" : "git-branch"} />
      <span>
        {status.branch}
        {divergence}
      </span>
    </span>
  );
}

interface ExplorerTreeRowProps {
  row: ExplorerEntryRow;
  focused: boolean;
  /** A restore just put the focus here: the row is marked for a moment. */
  restored: boolean;
  tabbable: boolean;
  expanded: boolean;
  status: ExplorerChangeStatus | undefined;
  showCollapseLevel: boolean;
  onActivate(entry: ExplorerEntry): void;
  onFocusRow(relative: string): void;
  onCollapseToDepth(relative: string, depth: number): void;
  setRowRef(relative: string, node: HTMLDivElement | null): void;
}

function ExplorerTreeRow({
  row,
  focused,
  restored,
  tabbable,
  expanded,
  status,
  showCollapseLevel,
  onActivate,
  onFocusRow,
  onCollapseToDepth,
  setRowRef,
}: ExplorerTreeRowProps) {
  const { entry, depth } = row;
  const canExpand = isExpandableKind(entry.kind);
  return (
    <div
      role="treeitem"
      aria-level={depth + 1}
      aria-expanded={canExpand ? expanded : undefined}
      aria-selected={focused}
      data-pane-ade-slot="explorer-row"
      data-kind={entry.kind}
      data-restored={restored}
      data-explorer-path={entry.relative}
      tabIndex={tabbable ? 0 : -1}
      title={rowTitle(entry)}
      onClick={() => onActivate(entry)}
      onFocus={() => {
        if (!focused) onFocusRow(entry.relative);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        onActivate(entry);
      }}
      ref={(node) => setRowRef(entry.relative, node)}
    >
      <Indent depth={depth} />
      <span data-pane-ade-slot="explorer-caret" aria-hidden="true">
        {canExpand ? expanded ? <Icon name="chevron-down" /> : <Icon name="chevron-right" /> : null}
      </span>
      <RowIcon entry={entry} />
      <span data-pane-ade-slot="explorer-label">{entry.name}</span>
      <span data-pane-ade-slot="explorer-trailing">
        {status ? (
          <span
            data-pane-ade-slot="explorer-change"
            data-status={status}
            title={CHANGE_TITLE[status]}
          >
            {CHANGE_BADGE[status]}
          </span>
        ) : null}
        {showCollapseLevel ? (
          <Button
            variant="ghost"
            size="icon"
            data-action="collapse-level"
            title={`Collapse all folders to level ${depth + 1}`}
            aria-label={`Collapse all folders to level ${depth + 1}`}
            onClick={(event) => {
              event.stopPropagation();
              onCollapseToDepth(entry.relative, depth);
            }}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <Icon name="chevrons-down-up" />
          </Button>
        ) : null}
      </span>
    </div>
  );
}

interface RowNoteProps {
  row: Exclude<ExplorerRow, ExplorerEntryRow>;
  onReload(relative: string): void;
}

function RowNote({ row, onReload }: RowNoteProps) {
  if (row.kind === "error") {
    return (
      <div data-pane-ade-slot="explorer-error" style={{ paddingLeft: row.depth * INDENT }}>
        <span role="alert">{row.message}</span>
        <Button size="xs" variant="outline" onClick={() => onReload(row.relative)}>
          retry
        </Button>
      </div>
    );
  }
  return (
    <div data-pane-ade-slot="explorer-note" style={{ paddingLeft: row.depth * INDENT }}>
      {row.kind === "truncated" ? `showing the first ${EXPLORER_MAX_ENTRIES} entries` : "loading…"}
    </div>
  );
}

interface ChangeRowsProps {
  changes: ExplorerChanges;
  rows: ExplorerRow[];
  onRefresh(): void;
  renderRow: (row: ExplorerRow) => ReactNode;
}

function ChangeRows({ changes, rows, onRefresh, renderRow }: ChangeRowsProps) {
  if (changes.kind === "idle" || changes.kind === "loading") {
    return <div data-pane-ade-slot="explorer-note">loading…</div>;
  }
  if (changes.kind === "error") {
    return (
      <div data-pane-ade-slot="explorer-error">
        <span role="alert">{changes.message}</span>
        <Button size="xs" variant="outline" onClick={onRefresh}>
          retry
        </Button>
      </div>
    );
  }
  if (!changes.repo) return <div data-pane-ade-slot="explorer-note">not a git repository</div>;
  if (rows.length === 0) return <div data-pane-ade-slot="explorer-note">no changes</div>;
  return (
    <>
      {rows.map(renderRow)}
      {changes.truncated ? (
        <div data-pane-ade-slot="explorer-note">
          showing the first {EXPLORER_MAX_CHANGES} changed files
        </div>
      ) : null}
    </>
  );
}

interface RowIconProps {
  entry: ExplorerEntry;
}

function rowTitle(entry: ExplorerEntry): string {
  if (entry.kind === "symlink-broken") return `${entry.relative} — broken symlink`;
  if (entry.kind === "symlink-file" || entry.kind === "symlink-dir") {
    return entry.target ? `${entry.relative} → ${entry.target}` : entry.relative;
  }
  return entry.relative;
}

function RowIcon({ entry }: RowIconProps) {
  if (entry.kind === "symlink-broken") return <Icon name="unlink" />;
  if (entry.kind === "symlink-dir" || entry.kind === "symlink-file") {
    return <Icon name="link-2" />;
  }
  return (
    <Suspense fallback={<svg data-pane-ade-slot="icon" />}>
      <FileTypeIcon name={entry.name} directory={isDirectoryKind(entry.kind)} />
    </Suspense>
  );
}

interface IndentProps {
  depth: number;
}

interface ExplorerIndentStyle extends CSSProperties {
  "--explorer-depth": number;
}

function Indent({ depth }: IndentProps) {
  if (depth === 0) return null;
  const style: ExplorerIndentStyle = { "--explorer-depth": depth };
  return <span data-pane-ade-slot="explorer-indent" aria-hidden="true" style={style} />;
}
