import { compareChangePaths } from "@pane-ade/contracts/git";
import { resolveWirePath } from "@pane-ade/sdk";
import { type ExplorerChange, type ExplorerEntry, isExpandableKind } from "../shared/index.ts";
import { compilePatterns, matchPatterns } from "../shared/patterns.ts";
import type { ExplorerPaneState } from "./state.ts";

export type ExplorerEntryRow = { kind: "entry"; entry: ExplorerEntry; depth: number };

export type ExplorerRow =
  | ExplorerEntryRow
  | { kind: "loading"; relative: string; depth: number }
  | { kind: "error"; relative: string; depth: number; message: string }
  | { kind: "truncated"; relative: string; depth: number };

export function isEntryRow(row: ExplorerRow): row is ExplorerEntryRow {
  return row.kind === "entry";
}

// @unit explorer.build-rows Flatten the expanded tree into visible rows
// Walks only expanded directories, so the tree stays lazy: a
// collapsed directory and its listing are never rendered.
export function buildRows(pane: ExplorerPaneState, expanded: readonly string[]): ExplorerRow[] {
  const rows: ExplorerRow[] = [];
  const walk = (relative: string, depth: number): void => {
    const listing = pane.listings[relative];
    if (!listing) {
      if (pane.loading[relative]) rows.push({ kind: "loading", relative, depth });
      const message = pane.errors[relative];
      if (message) rows.push({ kind: "error", relative, depth, message });
      return;
    }
    for (const entry of listing.entries) {
      rows.push({ kind: "entry", entry, depth });
      if (isExpandableKind(entry.kind) && expanded.includes(entry.relative)) {
        walk(entry.relative, depth + 1);
      }
    }
    if (listing.truncated) rows.push({ kind: "truncated", relative, depth });
    const message = pane.errors[relative];
    if (message) rows.push({ kind: "error", relative, depth, message });
  };
  walk("", 0);
  return rows;
}

interface ChangeNode {
  name: string;
  relative: string;
  kind: "dir" | "file";
  children: Map<string, ChangeNode>;
}

function changeTree(changes: readonly ExplorerChange[]): ChangeNode {
  const root: ChangeNode = { name: "", relative: "", kind: "dir", children: new Map() };
  // Sorted paths insert each folder's children in tree order, so the walk needs no sort of its own.
  const sorted = [...changes].sort((a, b) => compareChangePaths(a.path, b.path));
  for (const change of sorted) {
    const parts = change.path.split("/").filter((part) => part !== "" && part !== ".");
    let node = root;
    parts.forEach((part, index) => {
      const isFile = index === parts.length - 1;
      const relative = node.relative === "" ? part : `${node.relative}/${part}`;
      let child = node.children.get(part);
      if (!child) {
        child = { name: part, relative, kind: isFile ? "file" : "dir", children: new Map() };
        node.children.set(part, child);
      } else if (!isFile && child.kind === "file") {
        child.kind = "dir";
      }
      node = child;
    });
  }
  return root;
}

// @unit explorer.build-change-rows Flatten git-changed files into a folder tree
// Builds the folders from the changed paths themselves, so only
// directories that contain changes appear and every one starts expanded.
export function buildChangeRows(pane: ExplorerPaneState, hidden: readonly string[]): ExplorerRow[] {
  const hiddenRules = pane.showHidden ? [] : compilePatterns(hidden);
  const rows: ExplorerRow[] = [];
  const walk = (node: ChangeNode, depth: number): void => {
    for (const child of node.children.values()) {
      if (matchPatterns(hiddenRules, child.relative) === true) continue;
      const entry: ExplorerEntry = {
        name: child.name,
        path: resolveWirePath(pane.root, child.relative),
        relative: child.relative,
        kind: child.kind,
      };
      rows.push({ kind: "entry", entry, depth });
      if (child.kind === "dir" && !pane.changeCollapsed.includes(child.relative)) {
        walk(child, depth + 1);
      }
    }
  };
  walk(changeTree(pane.changes.kind === "ready" ? pane.changes.changes : []), 0);
  return rows;
}
