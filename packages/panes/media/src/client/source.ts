import { type Pane, useFileWatch, useFileWorkspaceId } from "@pane-ade/ui";
import { useCallback, useEffect, useState } from "react";
import type { MediaRef } from "../shared/index.ts";
import { mediaUrl, probeMedia } from "./api.ts";

type MediaStatus = "empty" | "loading" | "ready" | "error";

export interface SourceSnapshot {
  status: MediaStatus;
  error: string | null;
  size: number | null;
  mime: string | null;
  url: string | null;
}

interface MediaSourceState extends SourceSnapshot {
  reload(): void;
}

const EMPTY: SourceSnapshot = {
  status: "empty",
  error: null,
  size: null,
  mime: null,
  url: null,
};

const LOADING: SourceSnapshot = {
  status: "loading",
  error: null,
  size: null,
  mime: null,
  url: null,
};

/** A URL source reloads by asking again under a fresh query, so no cache answers it. */
function reloadedUrl(url: string, nonce: number): string {
  if (nonce === 0) return url;
  return `${url}${url.includes("?") ? "&" : "?"}reload=${nonce}`;
}

// @unit media.source Probe a media path and build its view URL
// The body stays on the element (`<img>`/`<video>`) so video can
// stream and seek over Range. The HEAD probe supplies status errors, size
// and content type without downloading it. A URL source is shown as given:
// its server answers the element directly, and the element reports a failure.
export function useMediaSource(pane: Pane, ref: MediaRef): MediaSourceState {
  const path = ref?.kind === "file" ? ref.path : null;
  const url = ref?.kind === "url" ? ref.url : null;
  const [nonce, setNonce] = useState(0);
  // @call ui.use-file-workspace-id Find the workspace (so the host) the file is on
  const workspaceId = useFileWorkspaceId(pane);
  const [snapshot, setSnapshot] = useState<SourceSnapshot>(path !== null ? LOADING : EMPTY);

  // Only a file is probed; a URL source follows from the URL and the reload count alone.
  useEffect(() => {
    if (path === null || workspaceId === null) {
      setSnapshot(EMPTY);
      return undefined;
    }
    const controller = new AbortController();
    setSnapshot(LOADING);
    // @call media.probe Probe size and type without downloading the body
    probeMedia(path, workspaceId, controller.signal)
      .then(({ size, mime }) => {
        if (controller.signal.aborted) return;
        // @call media.url Build the streaming URL
        setSnapshot({
          status: "ready",
          error: null,
          size,
          mime,
          url: mediaUrl(path, workspaceId, nonce === 0 ? undefined : nonce),
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setSnapshot({
          status: "error",
          error: error instanceof Error ? error.message : String(error),
          size: null,
          mime: null,
          url: null,
        });
      });
    return () => controller.abort();
  }, [path, workspaceId, nonce]);

  // @unit media.reload-source Reload the file from the workspace
  const reload = useCallback(() => setNonce((value) => value + 1), []);
  // @call ui.use-file-watch Reload when the file changes on disk
  useFileWatch(pane, path, reload);
  if (url !== null) {
    return {
      status: "ready",
      error: null,
      size: null,
      mime: null,
      url: reloadedUrl(url, nonce),
      reload,
    };
  }
  return { ...snapshot, reload };
}
