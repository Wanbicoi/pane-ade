import { manifest } from "./index.ts";

// An attachment is served at `<pane's HTTP root>/attachment/<id>`: the server redirects there to
// Jira's signed media URL, in jira.ts (./docs/examples/user-panes/jira/src/server/jira.ts:236).

/** The attachment id in a path below the pane's HTTP root, or undefined for any other path. */
export function attachmentIdOf(path: string): string | undefined {
  // The input is one URL path, not a params object: the anchored pattern both matches the route and
  // takes the digits-only id, so nothing else (`..`, a slash, a query) reaches Jira's URL.
  return /^\/attachment\/(\d+)$/.exec(path)?.[1];
}

/** The URL the browser loads an attachment from: an `<img>`, a `<video>`, the media viewer. */
export function attachmentUrl(id: string): string {
  return `/api/user-panes/${encodeURIComponent(manifest.id)}/http/attachment/${encodeURIComponent(id)}`;
}
