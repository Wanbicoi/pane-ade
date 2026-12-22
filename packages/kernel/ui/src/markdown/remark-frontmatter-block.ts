interface MdastNode {
  type: string;
  lang?: string | null;
  value?: string;
}

interface MdastRoot {
  children: MdastNode[];
}

// @unit ui.markdown-frontmatter Show the leading YAML frontmatter as a code block
// remark-frontmatter parses the block into a `yaml` node, which react-markdown drops. It becomes
// a `yaml` code block at the top of the document, so the viewer shows the metadata.
export function remarkFrontmatterBlock(): (tree: MdastRoot) => MdastRoot {
  return (tree) => ({
    ...tree,
    children: tree.children.map((node) =>
      node.type === "yaml" ? { ...node, type: "code", lang: "yaml" } : node,
    ),
  });
}
