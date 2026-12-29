import { errorMessage, parsePaneConfig } from "@pane-ade/sdk";
import {
  Button,
  Card,
  CardBody,
  type FileTarget,
  Markdown,
  markdownFileLinkPlacement,
  type Pane,
  trpcSend,
  useFileWatch,
  useFileWorkspaceId,
  workbench,
} from "@pane-ade/ui";
import { type ReactElement, useCallback, useEffect, useRef, useState } from "react";
import { type MarkdownPaneConfig, markdownPaneDefinition } from "../../shared/index.ts";
import { readFile } from "../api.ts";
import { FilePathForm } from "../FilePathForm.tsx";
import { useRestoredBlock } from "./restored-block.ts";

const MAX_RENDER_CHARS = 1_000_000;

// @unit editor.markdown-pane Render a markdown file read-only
// Fetches the saved file from the content route, renders GFM, and
// keeps large documents behind an explicit render-anyway step.
export function MarkdownPane({ pane }: { pane: Pane }): ReactElement {
  // NOTE: The pane config owns the path; the input is an edit buffer until it sends
  // `pane.update`. The pane is keyed by path, so a new file resets it.
  const path = parsePaneConfig(markdownPaneDefinition, pane.config).path ?? null;
  // @call ui.use-file-workspace-id Find the workspace (so the host) the file is on
  const workspaceId = useFileWorkspaceId(pane);
  const [pathInput, setPathInput] = useState(path ?? "");
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [renderAnyway, setRenderAnyway] = useState(false);
  const lastPath = useRef<string | null>(path);
  const requestId = useRef(0);

  // @unit editor.markdown-load Load the markdown file and show it
  const load = useCallback(() => {
    const id = ++requestId.current;
    const changed = lastPath.current !== path;
    lastPath.current = path;
    setError(null);
    setLinkError(null);
    setRenderAnyway(false);
    if (!path) {
      setContent(null);
      setLoading(false);
      return;
    }
    if (changed) setContent(null);
    setLoading(true);
    // @call editor.read-file Read the file from the workspace
    readFile(path, workspaceId)
      .then((text) => {
        if (id === requestId.current) {
          setContent(text);
          setLoading(false);
        }
      })
      .catch((cause) => {
        if (id === requestId.current) {
          setContent(null);
          setError(errorMessage(cause));
          setLoading(false);
        }
      });
  }, [path, workspaceId]);

  useEffect(() => {
    load();
    return () => {
      requestId.current += 1;
    };
  }, [load]);

  // @call ui.use-file-watch Reload the preview when the file changes on disk
  useFileWatch(pane, path, load);

  const tooLarge = content !== null && content.length > MAX_RENDER_CHARS && !renderAnyway;
  const empty = content !== null && content.trim().length === 0;

  // @unit editor.markdown-submit-path Open the typed path in this pane
  const submitPath = (): void => {
    const next = pathInput.trim();
    if (!next) return;
    // @call server.app-update-pane Point the pane at the file
    trpcSend("pane.update", {
      paneId: pane.id,
      config: { path: next } satisfies MarkdownPaneConfig,
    });
  };

  // @unit editor.markdown-allow-large Render a document over the size limit anyway
  const allowLargeDocument = (): void => setRenderAnyway(true);

  return (
    <MarkdownPaneView
      paneId={pane.id}
      workspaceId={workspaceId}
      path={path}
      pathInput={pathInput}
      onPathInput={setPathInput}
      onSubmitPath={submitPath}
      content={content}
      error={error}
      linkError={linkError}
      loading={loading}
      tooLarge={tooLarge}
      empty={empty}
      onLoad={load}
      onRenderAnyway={allowLargeDocument}
      onLinkError={setLinkError}
    />
  );
}

export interface MarkdownPaneViewProps {
  paneId: string;
  /** The workspace whose host the file is on, so images beside it can be read. */
  workspaceId: string | null;
  path: string | null;
  pathInput: string;
  onPathInput: (value: string) => void;
  onSubmitPath: () => void;
  content: string | null;
  error: string | null;
  linkError: string | null;
  loading: boolean;
  tooLarge: boolean;
  empty: boolean;
  onLoad: () => void;
  onRenderAnyway: () => void;
  onLinkError: (message: string | null) => void;
}

// @unit editor.markdown-pane-view Render the markdown pane for one loading state
export function MarkdownPaneView({
  paneId,
  workspaceId,
  path,
  pathInput,
  onPathInput,
  onSubmitPath,
  content,
  error,
  linkError,
  loading,
  tooLarge,
  empty,
  onLoad,
  onRenderAnyway,
  onLinkError,
}: MarkdownPaneViewProps): ReactElement {
  const bodyRef = useRef<HTMLDivElement>(null);
  const rendered = path !== null && !error && content !== null && !tooLarge && !empty;
  // @call editor.markdown-restored-block Scroll to and flash the block a landing put the preview on
  useRestoredBlock(paneId, path, bodyRef, rendered);

  // @unit editor.markdown-follow-file-link Open a file linked from the preview
  const followFileLink = (target: FileTarget): void => {
    // @call ui.markdown-file-link-placement Read where a file link opens
    const placement = markdownFileLinkPlacement();
    // @call ui.open Open the linked file beside the preview, or on the chain the config names
    void workbench
      .open({
        target: { kind: "file", path: target.path, line: target.line, col: target.col },
        from: { paneId, path: path ?? undefined },
        placement,
        inline: true,
      })
      .then((result) => onLinkError(result.ok ? null : result.message));
  };

  return (
    <Card>
      <CardBody>
        {!path && (
          <FilePathForm
            value={pathInput}
            onChange={onPathInput}
            onSubmit={onSubmitPath}
            placeholder="/absolute/path/to/README.md"
          />
        )}
        {path && error && (
          <div data-pane-ade-slot="markdown-error">
            <p data-pane-ade-slot="error-message" role="alert">
              {error}
            </p>
            <Button size="xs" variant="outline" onClick={onLoad}>
              retry
            </Button>
          </div>
        )}
        {path && linkError && (
          <p data-pane-ade-slot="link-error" role="alert">
            {linkError}
          </p>
        )}
        {path && !error && loading && content === null && (
          <p data-pane-ade-slot="markdown-loading">loading…</p>
        )}
        {path && !error && tooLarge && content !== null && (
          <div data-pane-ade-slot="markdown-too-large">
            <p data-pane-ade-slot="error-message">
              document is {content.length.toLocaleString()} characters; rendering may be slow.
            </p>
            <Button size="xs" variant="outline" onClick={() => onRenderAnyway()}>
              render anyway
            </Button>
          </div>
        )}
        {path && !error && empty && <p data-pane-ade-slot="markdown-empty">empty document</p>}
        {rendered && (
          <div data-pane-ade-slot="markdown-pane" ref={bodyRef}>
            <Markdown
              content={content}
              path={path}
              paneId={paneId}
              workspaceId={workspaceId}
              onFileLink={followFileLink}
              linkPane="markdown"
            />
          </div>
        )}
      </CardBody>
    </Card>
  );
}
