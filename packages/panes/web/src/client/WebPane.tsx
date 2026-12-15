import { parseExternalUrl, parsePaneConfig } from "@pane-ade/sdk";
import { Button, Icon, Input, type Pane, trpcSend } from "@pane-ade/ui";
import { type ReactElement, type SyntheticEvent, useState } from "react";
import { type WebPaneConfig, webPaneDefinition } from "../shared/index.ts";
import { EditSourceButton } from "./EditSourceButton.tsx";
import { localHtmlPath } from "./open-link.ts";
import { useLocalFileStatus } from "./useLocalFileStatus.ts";

// @unit web.web-pane Render a remote page in a sandboxed iframe (headless)
// The address bar stays usable when the remote site refuses embedding.
// The frame never gets `allow-same-origin`, so a page on pane-ade's own origin
// cannot reach the parent document.
export function WebPane({ pane }: { pane: Pane }): ReactElement {
  const config = parsePaneConfig(webPaneDefinition, pane.config);
  const url = typeof config.url === "string" ? parseExternalUrl(config.url) : null;
  // NOTE: The config owns the committed URL; the input is an edit buffer until it
  // sends `pane.update`. The pane is keyed by URL, so a new URL resets it.
  const [draft, setDraft] = useState(config.url ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // @call web.local-html-path Learn which local HTML file the page is, if it is one
  const htmlPath = url ? localHtmlPath(url) : undefined;

  // @unit web.navigate Go to the typed URL
  const navigate = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const next = parseExternalUrl(draft);
    if (!next) {
      setProblem("enter an http(s) URL");
      return;
    }
    setProblem(null);
    setDraft(next);
    // @call server.app-update-pane Point the pane at the URL
    trpcSend("pane.update", { paneId: pane.id, config: { url: next } satisfies WebPaneConfig });
  };

  // @unit web.reload Reload the page in the frame
  const reload = (): void => setReloadKey((key) => key + 1);

  // @unit web.open-externally Open the page in a browser tab
  const openExternally = (): void => {
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  };

  return (
    <div data-pane-ade-slot="web-pane">
      <form data-pane-ade-slot="web-bar" onSubmit={navigate}>
        <Input
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            setProblem(null);
          }}
          placeholder="https://example.com"
          spellCheck={false}
          aria-label="URL"
        />
        <Button type="submit" size="xs" variant="outline">
          go
        </Button>
        {url && (
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              title="Reload page"
              aria-label="Reload page"
              onClick={reload}
            >
              <Icon name="rotate-cw" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              title="Open in browser"
              aria-label="Open in browser"
              onClick={openExternally}
            >
              <Icon name="external-link" />
            </Button>
            {/* @call web.edit-source Edit the local page's source */}
            {htmlPath !== undefined && <EditSourceButton path={htmlPath} />}
          </>
        )}
      </form>
      {problem && (
        <p data-pane-ade-slot="error-message" role="alert">
          {problem}
        </p>
      )}
      {url ? (
        // @call web.page-frame Show the page, or why the server refuses the local file
        <PageFrame key={reloadKey} url={url} />
      ) : (
        <p data-pane-ade-slot="empty-hint">enter a URL to open it here</p>
      )}
    </div>
  );
}

interface PageFrameProps {
  url: string;
}

// @unit web.page-frame Show the page in a sandboxed frame, or why the server refuses a local file
// The pane keys it by reload, so a reload asks the server again.
function PageFrame({ url }: PageFrameProps): ReactElement | null {
  // @call web.local-file-status Learn whether the server serves the local file
  const file = useLocalFileStatus(url);

  switch (file.status) {
    case "asking":
      return null;
    case "refused":
      return (
        <p data-pane-ade-slot="error-message" role="alert">
          {file.message}
        </p>
      );
    case "served":
      return (
        <>
          <iframe
            data-pane-ade-slot="web-frame"
            src={url}
            title={new URL(url).host}
            sandbox="allow-scripts allow-forms allow-downloads"
            referrerPolicy="no-referrer"
          />
          <p data-pane-ade-slot="web-hint">Some sites block embedding — use open in browser.</p>
        </>
      );
    default: {
      const unhandled: never = file;
      return unhandled;
    }
  }
}
