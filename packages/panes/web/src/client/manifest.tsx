import { type Pane, parsePaneConfig } from "@pane-ade/sdk";
import {
  type ClientContext,
  type ClientManifest,
  linkOpenContext,
  type PaneView,
} from "@pane-ade/sdk/client";
import { reportError, workbench } from "@pane-ade/ui";
import { type WebPaneConfig, webPaneDefinition } from "../shared/index.ts";
import { webManifest } from "../shared/manifest.ts";
import { openExternalUrl } from "./open-external.ts";
import { webFileOpener, webHtmlOpener, webOpener } from "./open-link.ts";
import { WebPane } from "./WebPane.tsx";

// @unit web.title Label a web pane with its host
function webTitle(pane: Pane): string {
  const { url } = parsePaneConfig(webPaneDefinition, pane.config);
  if (!url) return "web";
  try {
    return new URL(url).host;
  } catch {
    return "web";
  }
}

// @unit web.pane-web Web pane #pane
const webView: PaneView = {
  // @call web.open-link Open a link from another pane in a web pane
  // @call web.open-file Open a local HTML file in a web pane
  // @call web.title Label the tab with the site's host
  // @call web.navigate Type a URL and go
  // @call web.reload Reload the page
  // @call web.open-externally Open the page in the browser
  // @call web.edit-source Open a local HTML file's source in the editor
  // @call web.pane-web-commands Commands
  icon: "globe",
  title: webTitle,
  // NOTE: The config owns the URL; a new URL gets a fresh address bar.
  View: ({ pane }) => (
    <WebPane
      key={`${pane.id}:${parsePaneConfig(webPaneDefinition, pane.config).url ?? ""}`}
      pane={pane}
    />
  ),
};

// @unit web.cmd-new-web pane.newWeb — New web pane
const newWebCommand = () =>
  // @call ui.open Open an empty pane with an address bar
  void workbench.open({
    target: { kind: "pane", type: "web", config: { url: null } satisfies WebPaneConfig },
    duplicate: true,
  });

// @unit web.cmd-open-link web.openLink — Open a URL in a web pane
// A link pattern runs this with the URL as `url`; text that is not an http(s)
// URL is refused with a warning. With no `url` it opens an empty pane, like
// `pane.newWeb`.
const openLinkCommand = (args?: Record<string, unknown>) => {
  const url = typeof args?.url === "string" ? args.url : null;
  if (url === null) {
    // @call web.cmd-new-web Open an empty pane instead
    newWebCommand();
    return;
  }
  // @call ui.open Open the URL as a tab, split or replacement
  void workbench.open({ target: { kind: "url", url }, ...linkOpenContext(args) });
};

// @unit web.cmd-open-file web.openFile — Open a local HTML file in a web pane
// A link pattern runs this with the path as `text`. A relative path resolves from
// `sourcePath`, else from the workspace. With no `text` it does nothing but warn.
const openFileCommand = (args?: Record<string, unknown>) => {
  const path = typeof args?.text === "string" ? args.text : null;
  if (path === null) {
    reportError(new Error("no file to open"), { severity: "warning", source: "web.openFile" });
    return;
  }
  // @call ui.open Open the file as a tab, split or replacement
  void workbench.open({
    target: { kind: "file", path },
    view: { id: "web" },
    ...linkOpenContext(args),
  });
};

// @unit web.cmd-open-external web.openExternal — Open a URL in a new browser tab
// A link pattern runs this with the URL as `url`. With no `url` it does nothing
// but warn, since there is no empty browser tab to show.
const openExternalCommand = (args?: Record<string, unknown>) => {
  // @call web.open-external-url Open the URL in a browser tab
  openExternalUrl(typeof args?.url === "string" ? args.url : "");
};

// @unit web.pane-web-commands Commands
const webCommands = {
  // @call web.cmd-open-external Open a URL in a browser tab
  "web.openExternal": openExternalCommand,
  // @call web.cmd-new-web New web pane
  "pane.newWeb": newWebCommand,
  // @call web.cmd-open-link Open a URL in a web pane
  "web.openLink": openLinkCommand,
  // @call web.cmd-open-file Open a local HTML file in a web pane
  "web.openFile": openFileCommand,
};

// @unit web.client Contribute the web pane UI
// Owns the sandboxed iframe pane, its address bar, and the link
// opener that turns URL clicks in other panes into web panes.
function defineWebManifest(): ClientManifest {
  return {
    ...webManifest,
    // Offers the editor for the source of a local HTML file.
    requires: ["editor"],
    views: { web: webView },
    commandHandlers: webCommands,
    activate(ctx: ClientContext) {
      ctx.registerOpener(webOpener);
      ctx.registerOpener(webFileOpener);
      ctx.registerOpener(webHtmlOpener);
    },
  };
}

export const webClientManifest = defineWebManifest();
