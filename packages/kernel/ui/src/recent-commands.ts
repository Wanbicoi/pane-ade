const STORAGE_KEY = "pane-ade.recent-commands.v1";
const MAX_RECENT = 10;

let memory: string[] | null = null;

function load(): string[] {
  if (memory) return memory;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    memory = Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string").slice(0, MAX_RECENT)
      : [];
  } catch {
    // NOTE: Unreadable storage or malformed JSON is an expected answer: no recents yet.
    memory = [];
  }
  return memory;
}

// @unit ui.record-command Remember the command as recent
// Newest first, each id once, capped. Storage that throws leaves the in-memory list.
/** @internal Called by `runCommand`; panes read the result through `getRecentCommands`. */
export function recordCommand(id: string): void {
  memory = [id, ...load().filter((known) => known !== id)].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
  } catch {
    // NOTE: Unavailable or full: the list lasts until reload.
  }
}

// @unit ui.recent-commands Read recent command ids
export function getRecentCommands(): readonly string[] {
  return load();
}

/** @public Test seam: forget the in-memory copy so the next read loads from storage. */
export function resetRecentCommands(): void {
  memory = null;
}
