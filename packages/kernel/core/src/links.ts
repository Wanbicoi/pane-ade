const MAX_URL_LENGTH = 2048;

function hasControlCharacters(value: string): boolean {
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

// @unit core.parse-external-url Validate and normalize a link target
// Only absolute http(s) URLs with a host and no embedded credentials
// pass. Everything else, including `javascript:`, `data:`, `file:`, `blob:`,
// `about:`, and `mailto:`, is rejected so no other scheme reaches a pane or
// the system browser.
export function parseExternalUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_URL_LENGTH) return null;
  if (hasControlCharacters(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username !== "" || parsed.password !== "") return null;
  if (parsed.hostname === "") return null;
  return parsed.href;
}
