interface HastPosition {
  start: { line: number };
}

interface HastNode {
  type: string;
  position?: HastPosition;
  properties?: Record<string, unknown>;
}

interface HastRoot {
  children: HastNode[];
}

// @unit ui.markdown-source-lines Mark each top-level block with the source line it starts on
// The renderer keeps the parser's position on every block, so a pane can find the rendered block
// for a line of the file (`data-source-line`). It runs before the sections nest the blocks, so
// each block keeps its mark inside its section.
export function rehypeSourceLines(): (tree: HastRoot) => void {
  return (tree) => {
    for (const node of tree.children) {
      if (node.type !== "element" || node.position === undefined) continue;
      node.properties = { ...node.properties, dataSourceLine: node.position.start.line };
    }
  };
}
