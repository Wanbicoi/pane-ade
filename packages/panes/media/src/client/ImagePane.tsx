import { parsePaneConfig } from "@pane-ade/sdk";
import { Button, Card, CardBody, type Pane, usePaneHandlers } from "@pane-ade/ui";
import type { CSSProperties, ReactElement } from "react";
import { imagePaneDefinition, mediaRefOf } from "../shared/index.ts";
import { MediaPathForm } from "./PathForm.tsx";
import { type SourceSnapshot, useMediaSource } from "./source.ts";
import { useImageZoom } from "./useImageZoom.ts";
import { formatBytes, formatMime, type Size, sourceName, sourceWhere } from "./view.ts";

// @unit media.image-pane Show an image with fit and zoom controls
export function ImagePane({
  pane,
  preview,
}: {
  pane: Pane;
  preview?: { source: SourceSnapshot; natural?: Size };
}): ReactElement {
  const config = parsePaneConfig(imagePaneDefinition, pane.config);
  const ref = mediaRefOf(config);
  const path = ref?.kind === "file" ? ref.path : null;
  // @call media.source Probe and load the image
  const live = useMediaSource(pane, ref);
  const source = preview ? { ...live, ...preview.source } : live;
  // @call media.image-zoom Own zoom, pan and drag
  const zoom = useImageZoom(source, preview?.natural ?? null);
  // The pane header's zoom and reload buttons act on this view.
  usePaneHandlers(pane.id, {
    zoomOut: zoom.zoomOut,
    zoomIn: zoom.zoomIn,
    fitToStage: zoom.fitToStage,
    actualSize: zoom.actualSize,
    reload: source.reload,
  });

  const ready = source.status === "ready" && source.url !== null;
  const error = zoom.loadError ?? (source.status === "error" ? source.error : null);
  // @call media.format-bytes Show the file size
  // @call media.format-mime Show the file type
  // @call media.file-name Show the file name
  const meta = [
    zoom.natural ? `${zoom.natural.width} × ${zoom.natural.height}` : null,
    source.size !== null ? formatBytes(source.size) : null,
    source.mime ? formatMime(source.mime) : null,
    zoom.natural ? `${Math.round(zoom.scale * 100)}%` : null,
  ].filter((part): part is string => part !== null);

  const frameStyle: CSSProperties = zoom.natural
    ? {
        width: zoom.content.width,
        height: zoom.content.height,
        transform: `translate(${zoom.clamped.x}px, ${zoom.clamped.y}px)`,
      }
    : { transform: `translate(${zoom.clamped.x}px, ${zoom.clamped.y}px)` };

  return (
    <Card>
      <CardBody>
        {ref && meta.length > 0 && (
          <p data-pane-ade-slot="media-meta" title={sourceWhere(ref)}>
            {meta.join(" · ")}
          </p>
        )}
        {!ref && (
          <>
            <MediaPathForm paneId={pane.id} path={path} />
            <p data-pane-ade-slot="media-hint">png, jpg, gif, webp, svg, avif</p>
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
        <div
          data-pane-ade-slot="media-stage"
          data-hidden={!ref || !ready}
          ref={zoom.stageRef}
          role="application"
          aria-label="image viewer"
          tabIndex={-1}
          onPointerDown={zoom.onPointerDown}
          onPointerMove={zoom.onPointerMove}
          onPointerUp={zoom.onPointerUp}
          onPointerCancel={zoom.onPointerUp}
          onDoubleClick={zoom.onDoubleClick}
          onKeyDown={zoom.onKeyDown}
        >
          {ready && !error && (
            <div
              data-pane-ade-slot="media-frame"
              data-sized={zoom.natural ? "true" : "false"}
              style={frameStyle}
            >
              <div data-pane-ade-slot="media-checkerboard" />
              <img
                data-pane-ade-slot="media"
                src={source.url ?? undefined}
                alt={ref ? sourceName(ref) : ""}
                draggable={false}
                style={{
                  visibility: zoom.natural ? "visible" : "hidden",
                  ...(zoom.natural ? { width: "100%", height: "100%" } : {}),
                }}
                onLoad={zoom.onImageLoad}
                onError={zoom.onImageError}
              />
            </div>
          )}
        </div>
      </CardBody>
    </Card>
  );
}
