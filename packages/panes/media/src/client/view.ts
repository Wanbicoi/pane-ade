import { resolveWirePath } from "@pane-ade/sdk";
import type { MediaRef } from "../shared/index.ts";

export interface Size {
  width: number;
  height: number;
}

interface ViewTransform {
  scale: number;
  x: number;
  y: number;
}

const MIN_SCALE = 0.05;
const MAX_SCALE = 16;

// @unit media.file-name Read the file name from a path
function fileName(path: string | null): string {
  if (!path) return "";
  const wire = resolveWirePath("/", path);
  return wire.slice(wire.lastIndexOf("/") + 1) || path;
}

/** The name a source shows: a file's name, or the name given with a URL. */
export function sourceName(ref: NonNullable<MediaRef>): string {
  return ref.kind === "file" ? fileName(ref.path) : ref.name;
}

/** Where a source points, for a hover title: the file path or the URL. */
export function sourceWhere(ref: NonNullable<MediaRef>): string {
  return ref.kind === "file" ? ref.path : ref.url;
}

// @unit media.format-bytes Format a byte count for the pane header
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${units[unit]}`;
}

// @unit media.format-duration Format a playback duration
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secondsPart = total % 60;
  const padded = String(secondsPart).padStart(2, "0");
  if (hours === 0) return `${minutes}:${padded}`;
  return `${hours}:${String(minutes).padStart(2, "0")}:${padded}`;
}

// @unit media.format-mime Shorten a content type for the pane header
export function formatMime(mime: string): string {
  const subtype = mime.split("/")[1] ?? "";
  return subtype.replace("+xml", "").replace(/^x-/, "");
}

// @unit media.fit-scale Scale an image to fit the stage without upscaling
export function fitScale(stage: Size, natural: Size): number {
  if (stage.width <= 0 || stage.height <= 0) return 1;
  if (natural.width <= 0 || natural.height <= 0) return 1;
  return Math.min(1, stage.width / natural.width, stage.height / natural.height);
}

export function clampScale(scale: number, fit: number): number {
  const minimum = Math.min(MIN_SCALE, fit);
  return Math.min(MAX_SCALE, Math.max(minimum, scale));
}

// @unit media.zoom-at-point Zoom around one point in the stage
// `pointer` is relative to the stage center; `view.x/y` is the frame
// offset from center. Keeping the natural-unit coordinate under the pointer
// fixed makes wheel zoom feel anchored.
export function zoomAtPoint(
  view: ViewTransform,
  pointer: { x: number; y: number },
  nextScale: number,
): ViewTransform {
  const ratio = nextScale / view.scale;
  return {
    scale: nextScale,
    x: pointer.x - (pointer.x - view.x) * ratio,
    y: pointer.y - (pointer.y - view.y) * ratio,
  };
}

/** Two fingers on the stage: how far apart they are, and where they sit between them. */
export interface Gesture {
  distance: number;
  midpoint: { x: number; y: number };
}

// @unit media.pinch-gesture Read the distance and midpoint of two touch points
// Both points are relative to the stage center, as the wheel's are.
export function pinchGesture(
  first: { x: number; y: number },
  second: { x: number; y: number },
): Gesture {
  return {
    distance: Math.hypot(second.x - first.x, second.y - first.y),
    midpoint: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
  };
}

// @unit media.pinch-zoom Scale around the fingers' midpoint, then pan by how far it moved
// The result is unclamped; the caller clamps scale and pan to the stage.
export function pinchView(view: ViewTransform, from: Gesture, to: Gesture): ViewTransform {
  // @call media.zoom-at-point Zoom around the fingers' midpoint
  const zoomed = zoomAtPoint(view, from.midpoint, view.scale * (to.distance / from.distance));
  return {
    scale: zoomed.scale,
    x: zoomed.x + (to.midpoint.x - from.midpoint.x),
    y: zoomed.y + (to.midpoint.y - from.midpoint.y),
  };
}

// The gap kept between an overflowing image's edge and the stage edge, so the edge shows.
const PAN_MARGIN = 24;

// @unit media.clamp-pan Keep the scaled image reachable inside the stage
// An image larger than the stage can pan until its edge is PAN_MARGIN from
// the stage edge; a smaller one stays centred.
function panLimit(content: number, stage: number): number {
  if (content <= stage) return 0;
  return (content - stage) / 2 + PAN_MARGIN;
}

export function clampPan(
  pan: { x: number; y: number },
  content: Size,
  stage: Size,
): { x: number; y: number } {
  const maxX = panLimit(content.width, stage.width);
  const maxY = panLimit(content.height, stage.height);
  return {
    x: Math.min(maxX, Math.max(-maxX, pan.x)),
    y: Math.min(maxY, Math.max(-maxY, pan.y)),
  };
}
