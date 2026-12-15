function pathDepth(relative: string): number {
  return relative.split("/").filter((part) => part !== "").length - 1;
}

// @unit explorer.collapse-depth Collapse a tree to one nesting level
// The action on a folder row keeps that row visible and collapses
// every folder at or below it, across the whole tree.
export function expandedToDepth(expanded: readonly string[], depth: number): string[] {
  return expanded.filter((relative) => relative === "" || pathDepth(relative) < depth);
}

// @unit explorer.change-collapse-depth Collapse changed-file folders below a depth
export function changeCollapsedToDepth(paths: readonly string[], depth: number): string[] {
  const collapsed = new Set<string>();
  for (const path of paths) {
    const parts = path.split("/").filter((part) => part !== "" && part !== ".");
    for (let index = 1; index < parts.length; index += 1) {
      if (index - 1 >= depth) collapsed.add(parts.slice(0, index).join("/"));
    }
  }
  return [...collapsed];
}

function parentOf(relative: string): string {
  const index = relative.lastIndexOf("/");
  return index === -1 ? "" : relative.slice(0, index);
}

// @unit explorer.has-expanded-sibling Tell whether a sibling folder is expanded
export function hasExpandedSibling(
  relative: string,
  folders: readonly string[],
  isExpanded: (relative: string) => boolean,
): boolean {
  const parent = parentOf(relative);
  return folders.some(
    (other) => other !== relative && parentOf(other) === parent && isExpanded(other),
  );
}
