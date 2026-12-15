interface EditorCursor {
  path: string;
  line: number;
  col: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function position(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 ? value : null;
}

// @unit editor.parse-cursor-view Read the cursor out of a stored pane view
// A stored view crossed the wire and may come from another file or an older
// pane, so anything unreadable is no cursor at all.
export function parseEditorCursor(raw: unknown): EditorCursor | null {
  if (!isRecord(raw) || typeof raw.path !== "string") return null;
  const line = position(raw.line);
  const col = position(raw.col);
  return line === null || col === null ? null : { path: raw.path, line, col };
}
