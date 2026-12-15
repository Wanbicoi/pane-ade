import { parsePaneConfig } from "@pane-ade/sdk";
import { Button, Card, CardBody, type Pane, usePaneHandlers } from "@pane-ade/ui";
import { type ReactElement, type SyntheticEvent, useEffect, useState } from "react";
import { mediaRefOf, videoPaneDefinition } from "../shared/index.ts";
import { MediaPathForm } from "./PathForm.tsx";
import { type SourceSnapshot, useMediaSource } from "./source.ts";
import { formatBytes, formatDuration, formatMime, sourceName, sourceWhere } from "./view.ts";

interface VideoMeta {
  width: number;
  height: number;
  duration: number;
}

// @unit media.video-pane Play a video with the native controls
export function VideoPane({
  pane,
  preview,
}: {
  pane: Pane;
  preview?: { source: SourceSnapshot; meta?: VideoMeta };
}): ReactElement {
  const config = parsePaneConfig(videoPaneDefinition, pane.config);
  const ref = mediaRefOf(config);
  // @call media.source Probe and load the video
  const live = useMediaSource(pane, ref);
  const source = preview ? { ...live, ...preview.source } : live;
  // The pane header's reload button acts on this player.
  usePaneHandlers(pane.id, { reload: source.reload });
  const [meta, setMeta] = useState<VideoMeta | null>(preview?.meta ?? null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (source.url === null) return;
    setMeta(null);
    setLoadError(null);
  }, [source.url]);

  const error = loadError ?? (source.status === "error" ? source.error : null);
  const ready = source.status === "ready" && source.url !== null;
  // @call media.format-duration Show the duration
  // @call media.format-bytes Show the file size
  // @call media.format-mime Show the file type
  const metaParts = [
    meta ? `${meta.width} × ${meta.height}` : null,
    meta ? formatDuration(meta.duration) : null,
    source.size !== null ? formatBytes(source.size) : null,
    source.mime ? formatMime(source.mime) : null,
  ].filter((part): part is string => part !== null);

  // @unit media.read-video-metadata Take the size and duration from the loaded video
  const readMetadata = (event: SyntheticEvent<HTMLVideoElement>): void => {
    const video = event.currentTarget;
    setMeta({
      width: video.videoWidth,
      height: video.videoHeight,
      duration: video.duration,
    });
  };

  // @unit media.explain-video-error Explain why playback failed
  const explainError = (event: SyntheticEvent<HTMLVideoElement>): void => {
    const code = event.currentTarget.error?.code;
    if (code === 2) {
      setLoadError("network error while reading the video");
    } else if (code === 1) {
      setLoadError("video playback was interrupted");
    } else {
      setLoadError("this browser cannot play this file");
    }
  };

  return (
    <Card>
      <CardBody>
        {ref && metaParts.length > 0 && (
          <p data-pane-ade-slot="media-meta" title={sourceWhere(ref)}>
            {metaParts.join(" · ")}
          </p>
        )}
        {!ref && (
          <>
            <MediaPathForm paneId={pane.id} path={null} placeholder="/absolute/path/to/file.mp4" />
            <p data-pane-ade-slot="media-hint">mp4, webm</p>
          </>
        )}
        {ref && error && (
          <p data-pane-ade-slot="media-error" role="alert">
            {error}
            <Button variant="outline" size="xs" onClick={source.reload}>
              retry
            </Button>
          </p>
        )}
        {ref && !error && source.status === "loading" && (
          <p data-pane-ade-slot="media-loading">loading {sourceName(ref)}…</p>
        )}
        <div data-pane-ade-slot="media-stage" data-video="true" data-hidden={!ref || !ready}>
          {ready && !error && (
            // biome-ignore lint/a11y/useMediaCaption: workspace files ship without caption tracks
            <video
              data-pane-ade-slot="media"
              key={source.url ?? "video"}
              src={source.url ?? undefined}
              controls
              playsInline
              preload="metadata"
              onLoadedMetadata={readMetadata}
              onError={explainError}
            />
          )}
        </div>
      </CardBody>
    </Card>
  );
}
