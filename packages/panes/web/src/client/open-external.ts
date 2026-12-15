import { parseExternalUrl } from "@pane-ade/sdk";
import { reportError } from "@pane-ade/ui";

interface OpenExternalDeps {
  open: typeof window.open;
  report: (error: Error, options: { severity: "warning"; source: string }) => unknown;
}

// @unit web.open-external-url Open an http(s) URL in a new browser tab
// Anything that is not a plain http(s) address is refused with a warning, so
// no other scheme leaves the app. Returns whether a tab was opened.
export function openExternalUrl(
  raw: string,
  deps: OpenExternalDeps = { open: (...args) => window.open(...args), report: reportError },
): boolean {
  // @call core.parse-external-url Accept only http(s) URLs
  const url = parseExternalUrl(raw);
  if (url === null) {
    deps.report(new Error(`refusing to open link: ${raw}`), {
      severity: "warning",
      source: "web.openExternal",
    });
    return false;
  }
  deps.open(url, "_blank", "noopener,noreferrer");
  return true;
}
