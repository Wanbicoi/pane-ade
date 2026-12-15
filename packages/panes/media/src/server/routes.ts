import { basename } from "node:path";
import type { WorkspaceLookup, WorkspacePathProblem } from "@pane-ade/sdk";
import type { ServerRoute, ServerRouteContext } from "@pane-ade/sdk/server";
import { mediaKindFor, mediaLimit, mediaMimeFor } from "../shared/formats.ts";

type MediaWorkspaces = Pick<WorkspaceLookup, "hostPath" | "locate">;

// @unit media.media-route Contribute the media content route
// Serves images and videos of the request's workspace, from its host, as raw
// HTTP bodies. The local host's files answer Range requests, so video seeking
// works without a custom parser; a host on another machine serves the whole
// file. Only allowlisted media types are served, which keeps the endpoint from
// becoming same-origin HTML.
export function createMediaRoutes(workspaces: MediaWorkspaces): ServerRoute[] {
  // @call media.handle-media-request Handle a media request
  const handle = (context: ServerRouteContext) => handleMediaRequest(context, workspaces);
  return [{ resource: "media", handle }];
}

// @unit media.handle-media-request Handle a media request
async function handleMediaRequest(
  { request }: ServerRouteContext,
  workspaces: MediaWorkspaces,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return error("method not allowed", 405);
  }
  // @call media.read-media Read media bytes
  return readMedia(request, workspaces);
}

// @unit media.read-media Read a media file
// Canonicalizes the target, checks the type/size
// policy, then returns the file body. Range, `HEAD` and `416` come from Bun.
async function readMedia(request: Request, workspaces: MediaWorkspaces): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const workspaceId = params.get("workspace");
  if (!workspaceId) return error("workspace is required", 400);
  const requested = params.get("path");
  if (!requested) return error("path is required", 400);

  let named: Awaited<ReturnType<MediaWorkspaces["hostPath"]>>;
  try {
    // @call workspace.path-host-path Find the host and the absolute path on it
    named = await workspaces.hostPath(workspaceId, requested);
  } catch (failure) {
    return error(failure instanceof Error ? failure.message : "workspace is not available", 400);
  }
  const { host } = named;

  // @call workspace.path-locate Canonicalize the path on the host
  const located = await workspaces.locate(workspaceId, named.path);
  if (!located.ok) return locateError(located.reason);
  const target = located.path;

  const kind = mediaKindFor(target);
  const mime = mediaMimeFor(target);
  if (!kind || !mime) return error("unsupported media type", 415);

  const info = await host.fs.stat(target);
  if (!info.isFile) return error("path is not a file", 400);
  if (info.size > mediaLimit(kind)) return error(`file too large (${kind} cap)`, 413);

  const etag = `"${info.size}-${Math.floor(info.mtimeMs)}"`;
  const plainGet = request.method === "GET" && request.headers.get("range") === null;
  if (plainGet && request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers: { etag, "cache-control": "no-cache" } });
  }

  const headers: Record<string, string> = {
    "content-type": mime,
    etag,
    "cache-control": "no-cache",
    "x-content-type-options": "nosniff",
    "cross-origin-resource-policy": "same-origin",
    "content-disposition": `inline; filename="${safeName(target)}"`,
  };
  if (request.headers.get("range") === null) {
    headers["accept-ranges"] = "bytes";
  }
  if (mime === "image/svg+xml") {
    headers["content-security-policy"] = "default-src 'none'; style-src 'unsafe-inline'";
  }
  return new Response(await host.fs.blob(target), { headers });
}

function safeName(target: string): string {
  return basename(target).replace(/[^\w.\- ]/g, "_");
}

function locateError(reason: WorkspacePathProblem): Response {
  if (reason === "permission") return error("permission denied", 403);
  return error("not found", 404);
}

function error(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "content-type": "application/json" },
  });
}
