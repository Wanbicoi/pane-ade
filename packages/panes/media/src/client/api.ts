import { apiError } from "@pane-ade/ui";

interface MediaProbe {
  size: number;
  mime: string;
}

const ERROR_MESSAGES: Readonly<Record<number, string>> = {
  400: "invalid media request",
  403: "permission denied",
  404: "file not found",
  405: "unsupported request",
  413: "file is too large",
  415: "unsupported media type",
};

// @unit media.probe Read media metadata without downloading the body
// `HEAD` responses have no body, so status codes carry the message.
export async function probeMedia(
  path: string,
  workspaceId: string,
  signal?: AbortSignal,
): Promise<MediaProbe> {
  // @call media.handle-media-request Answer the HEAD probe
  const response = await fetch(mediaUrl(path, workspaceId), {
    method: "HEAD",
    cache: "no-store",
    signal,
  });
  if (!response.ok) {
    const fallback = ERROR_MESSAGES[response.status] ?? `cannot open ${path}`;
    throw new Error(await apiError(response, fallback));
  }
  const size = Number(response.headers.get("content-length") ?? "0");
  return {
    size: Number.isFinite(size) ? size : 0,
    mime: response.headers.get("content-type") ?? "",
  };
}

// @unit media.url Build the media route URL for a path in a workspace
// The workspace decides which host's file the path names.
export function mediaUrl(path: string, workspaceId: string, nonce?: number): string {
  const params = new URLSearchParams({ workspace: workspaceId, path });
  if (nonce !== undefined) params.set("v", String(nonce));
  return `/api/media?${params.toString()}`;
}
