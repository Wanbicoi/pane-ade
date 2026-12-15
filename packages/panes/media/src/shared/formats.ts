import { resolveWirePath } from "@pane-ade/sdk";

type MediaKind = "image" | "video";

export const IMAGE_MIME_BY_EXT: Readonly<Record<string, string>> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
};

export const VIDEO_MIME_BY_EXT: Readonly<Record<string, string>> = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
const MAX_VIDEO_BYTES = 4 * 1024 * 1024 * 1024;

function extensionOf(path: string): string {
  const wire = resolveWirePath("/", path);
  const name = wire.slice(wire.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot).toLowerCase() : "";
}

// @unit media.kind-for Resolve the media kind of a path
export function mediaKindFor(path: string): MediaKind | null {
  const extension = extensionOf(path);
  if (IMAGE_MIME_BY_EXT[extension]) return "image";
  if (VIDEO_MIME_BY_EXT[extension]) return "video";
  return null;
}

// @unit media.mime-for Resolve the content type of a supported path
export function mediaMimeFor(path: string): string | null {
  const extension = extensionOf(path);
  return IMAGE_MIME_BY_EXT[extension] ?? VIDEO_MIME_BY_EXT[extension] ?? null;
}

export function mediaLimit(kind: MediaKind): number {
  return kind === "image" ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
}

export function isImagePath(path: string): boolean {
  return mediaKindFor(path) === "image";
}

export function isVideoPath(path: string): boolean {
  return mediaKindFor(path) === "video";
}
