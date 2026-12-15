import { parsePaneConfig } from "@pane-ade/sdk";
import type { Opener, OpenRequest, OpenSpec, ResolvedOpenTarget } from "@pane-ade/sdk/client";
import { clientState, fileContentUrl, shellWorkspaceId } from "@pane-ade/ui";
import { type WebPaneConfig, webPaneDefinition } from "../shared/index.ts";

// @unit web.open-link Claim a URL open for the web pane
// A web pane that already shows the same normalized URL is revealed; a web pane
// is never retargeted in place, so any other URL gets a new pane.
export const webOpener: Opener = {
  kinds: ["url"],
  open(target) {
    if (target.kind !== "url") throw new Error("the web pane opens URLs");
    return {
      type: "web",
      config: { url: target.url } satisfies WebPaneConfig,
      isSame: (pane) => parsePaneConfig(webPaneDefinition, pane.config).url === target.url,
      canReplace: () => false,
    };
  },
};

/** The workspace that asked for the open, else the shell's; null when there is none. */
function askingWorkspaceId(request: OpenRequest): string | null {
  return request.from?.workspaceId ?? shellWorkspaceId(clientState());
}

// The file is on the host of the workspace that contains it, else of the one that asked.
function fileSpec(target: ResolvedOpenTarget, request: OpenRequest): OpenSpec {
  if (target.kind !== "file") throw new Error("the web file opener opens files");
  const workspaceId = target.workspaceId ?? askingWorkspaceId(request);
  if (workspaceId === null) throw new Error("no workspace is open");
  const url = `${window.location.origin}${fileContentUrl(target.path, workspaceId)}`;
  return {
    type: "web",
    config: { url } satisfies WebPaneConfig,
    isSame: (pane) => parsePaneConfig(webPaneDefinition, pane.config).url === url,
    canReplace: () => false,
  };
}

const HTML_PATH = /\.html?$/i;

// @unit web.local-file-path Read the path of the local file a web pane shows
// The inverse of `fileSpec`: a URL on this page's origin and the file route names
// the file; any other URL names none.
export function localFilePath(url: string): string | undefined {
  const parsed = URL.parse(url);
  // The docs generator renders panes with no page, so there is no origin to match.
  if (!parsed || parsed.origin !== globalThis.location?.origin) return undefined;
  // @call ui.file-content-url Find the file route
  if (parsed.pathname !== URL.parse(fileContentUrl("", ""), parsed.origin)?.pathname)
    return undefined;
  return parsed.searchParams.get("path") ?? undefined;
}

// @unit web.local-html-path Read the path of the local HTML file a web pane shows
// A local file that is not HTML names none.
export function localHtmlPath(url: string): string | undefined {
  // @call web.local-file-path Find the local file the URL names
  const path = localFilePath(url);
  return path !== undefined && HTML_PATH.test(path) ? path : undefined;
}

// @unit web.open-file Open a local HTML file in a web pane
// Claims requests that ask for the `web` view. The file route serves the page
// and the sandboxed iframe gives it an opaque origin.
export const webFileOpener: Opener = {
  kinds: ["file"],
  view: "web",
  open: fileSpec,
};

// @unit web.open-html-default Claim a plain open of an HTML file for the web pane
// A request that names no view opens an `.html` file in a web pane, as an image
// opens in the image viewer; the `editor` view reaches the editor.
export const webHtmlOpener: Opener = {
  kinds: ["file"],
  match: (target) => target.kind === "file" && HTML_PATH.test(target.path),
  open: fileSpec,
};
