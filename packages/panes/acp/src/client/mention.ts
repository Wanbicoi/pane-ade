export interface Mention {
  path: string;
  label: string;
}

// @unit acp.mention-label Name a file the way the user reads it: from the workspace root
// A file outside the root keeps its whole path, so the name is never misleading.
export function mentionLabel(path: string, root: string | undefined): string {
  const base = root?.replace(/\/+$/, "");
  return base !== undefined && base !== "" && path.startsWith(`${base}/`)
    ? path.slice(base.length + 1)
    : path;
}

export function typedMentionStart(previous: string, next: string): boolean {
  return (
    next.length === previous.length + 1 &&
    next.startsWith(previous) &&
    next.endsWith("@") &&
    (previous === "" || /\s$/.test(previous))
  );
}

// @unit acp.used-mentions Keep the files the text still names
// A file picked and then deleted from the text is no longer attached.
export function usedMentions(text: string, mentions: readonly Mention[]): string[] {
  const named = mentions.filter((mention) => text.includes(`@${mention.label}`));
  return [...new Set(named.map((mention) => mention.path))];
}
