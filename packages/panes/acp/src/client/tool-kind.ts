interface ToolKind {
  icon: string;
  label: string;
}

const TOOL_KINDS: Readonly<Record<string, ToolKind>> = {
  read: { icon: "file-text", label: "read" },
  edit: { icon: "pencil", label: "edit" },
  delete: { icon: "trash-2", label: "delete" },
  move: { icon: "move", label: "move" },
  search: { icon: "search", label: "search" },
  execute: { icon: "square-terminal", label: "run" },
  think: { icon: "brain", label: "think" },
  fetch: { icon: "globe", label: "fetch" },
  switch_mode: { icon: "arrow-left-right", label: "switch mode" },
};

const OTHER: ToolKind = { icon: "wrench", label: "tool" };

// @unit acp.tool-kind Pick the icon and the name for a kind of tool call
// An agent may send a kind this list does not know, so anything else is a plain tool.
export function toolKind(kind: string): ToolKind {
  return TOOL_KINDS[kind] ?? OTHER;
}
