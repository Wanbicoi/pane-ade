import { isExpandableKind } from "../shared/index.ts";
import { type ExplorerEntryRow, type ExplorerRow, isEntryRow } from "./rows.ts";

type ExplorerNavIntent =
  | { type: "focus"; relative: string }
  | { type: "toggle"; relative: string }
  | { type: "activate"; relative: string }
  | { type: "none" };

interface ExplorerNavInput {
  rows: ExplorerRow[];
  active: string | null;
  key: string;
  isExpanded(relative: string): boolean;
}

function focus(row: ExplorerEntryRow | undefined): ExplorerNavIntent {
  return row ? { type: "focus", relative: row.entry.relative } : { type: "none" };
}

// @unit explorer.navigation Turn a key press into a focus, toggle or activate intent
// Pure over the visible rows, so the roving-focus rules stay testable
// without a browser. Returns null for keys the tree does not handle.
export function navigationIntent({
  rows,
  active,
  key,
  isExpanded,
}: ExplorerNavInput): ExplorerNavIntent | null {
  const entries = rows.filter(isEntryRow);
  const first = entries[0];
  if (!first) return null;
  const index = active === null ? -1 : entries.findIndex((row) => row.entry.relative === active);
  const current = index >= 0 ? entries[index] : undefined;

  if (key === "ArrowDown") {
    return focus(index < 0 ? first : (entries[index + 1] ?? first));
  }
  if (key === "ArrowUp") {
    return focus(
      index < 0 ? entries[entries.length - 1] : index === 0 ? first : entries[index - 1],
    );
  }
  if (key === "ArrowRight") {
    if (!current) return focus(first);
    if (isExpandableKind(current.entry.kind) && !isExpanded(current.entry.relative)) {
      return { type: "toggle", relative: current.entry.relative };
    }
    const next = entries[index + 1];
    return next && next.depth > current.depth ? focus(next) : { type: "none" };
  }
  if (key === "ArrowLeft") {
    if (!current) return { type: "none" };
    if (isExpandableKind(current.entry.kind) && isExpanded(current.entry.relative)) {
      return { type: "toggle", relative: current.entry.relative };
    }
    for (let position = index - 1; position >= 0; position -= 1) {
      const candidate = entries[position];
      if (candidate && candidate.depth < current.depth) return focus(candidate);
    }
    return { type: "none" };
  }
  if (key === "Enter" || key === " ") {
    return current ? { type: "activate", relative: current.entry.relative } : { type: "none" };
  }
  if (key === "Home") return focus(first);
  if (key === "End") return focus(entries[entries.length - 1]);
  return null;
}
