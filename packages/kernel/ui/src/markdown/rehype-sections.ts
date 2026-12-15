interface HastNode {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

interface HastRoot {
  children: HastNode[];
}

const HEADING = /^h([1-6])$/;

function headingLevel(node: HastNode): number {
  const match = node.type === "element" && node.tagName ? HEADING.exec(node.tagName) : null;
  return match ? Number(match[1]) : 0;
}

function sectionOf(): HastNode {
  return {
    type: "element",
    tagName: "section",
    properties: { dataPaneAdeSlot: "markdown-section" },
    children: [],
  };
}

// @unit ui.markdown-sections Nest each heading's content in a section
// The content after a heading, up to the next heading of the same or a higher
// level, goes in a `markdown-section` that follows the heading, so a theme can
// draw one guide line per heading level. A heading with no content gets none.
export function rehypeSections(): (tree: HastRoot) => void {
  return (tree) => {
    const out: HastNode[] = [];
    const open: { level: number; section: HastNode }[] = [];
    const place = (node: HastNode): void => {
      const top = open[open.length - 1];
      if (top) top.section.children?.push(node);
      else out.push(node);
    };
    for (const node of tree.children) {
      const level = headingLevel(node);
      if (level === 0) {
        place(node);
        continue;
      }
      while (open.length > 0 && (open[open.length - 1]?.level ?? 0) >= level) open.pop();
      place(node);
      const section = sectionOf();
      place(section);
      open.push({ level, section });
    }
    prune(out);
    tree.children = out;
  };
}

function prune(nodes: HastNode[]): void {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    if (node?.tagName !== "section" || !node.children) continue;
    prune(node.children);
    if (node.children.length === 0) nodes.splice(i, 1);
  }
}
