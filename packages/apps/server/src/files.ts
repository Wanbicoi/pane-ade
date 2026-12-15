import {
  fsErrorCode,
  type Host,
  type HostStat,
  isPermissionError,
  type WorkspaceLookup,
  type WorkspacePathProblem,
} from "@pane-ade/core";
import type { ServerRoute, ServerRouteContext } from "@pane-ade/sdk/server";
import { basename, dirname, extname, join } from "pathe";

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".css": "text/css; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jsx": "text/javascript; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".toml": "text/plain; charset=utf-8",
  ".ts": "text/plain; charset=utf-8",
  ".tsx": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".xml": "application/xml; charset=utf-8",
  ".yaml": "text/plain; charset=utf-8",
  ".yml": "text/plain; charset=utf-8",
};

type FileWorkspaces = Pick<WorkspaceLookup, "hostPath" | "locate">;

/** The largest file a request may read or write, read per request so a config change applies live. */
type MaxFileBytes = () => number;

interface FileRequestTarget {
  workspaceId: string;
  host: Host;
  path: string;
}

// @unit server.file-routes Contribute the file content routes
// Reads and writes any file the workspace's host can reach as raw HTTP bodies,
// so file content never competes with the terminal stream. The request names
// the workspace, whose host decides which machine's file it is; a workspace is
// not a boundary here, so the path may leave its root.
export function createFileRoutes(
  workspaces: FileWorkspaces,
  maxFileBytes: MaxFileBytes,
): ServerRoute[] {
  // @call server.handle-file-request Handle a file request
  return [
    {
      resource: "file",
      handle: (context) => handleFileRequest(context, workspaces, maxFileBytes),
    },
  ];
}

// @unit server.file-target Read the workspace and absolute path a file request names
// A `~` is the home of the workspace's host, not this server's. A relative path
// has no directory to start from on a host that is not this machine, so only an
// absolute path is accepted.
async function fileTarget(
  request: Request,
  workspaces: FileWorkspaces,
): Promise<FileRequestTarget | Response> {
  const params = new URL(request.url).searchParams;
  const workspaceId = params.get("workspace");
  if (!workspaceId) return error("workspace is required", 400);
  const requested = params.get("path");
  if (!requested) return error("path is required", 400);
  try {
    // @call workspace.path-host-path Find the host and the absolute path on it
    const { host, path } = await workspaces.hostPath(workspaceId, requested);
    return { workspaceId, host, path };
  } catch (failure) {
    return error(failure instanceof Error ? failure.message : "workspace is not available", 400);
  }
}

// @unit server.handle-file-request Handle a file request
async function handleFileRequest(
  { request }: ServerRouteContext,
  workspaces: FileWorkspaces,
  maxFileBytes: MaxFileBytes,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "PUT") return error("not found", 404);
  // @call server.file-target Find the host and path the request names
  const target = await fileTarget(request, workspaces);
  if (target instanceof Response) return target;
  if (request.method === "GET") {
    // @call server.read-file Read a file
    return readFile(request, target, workspaces, maxFileBytes);
  }
  // @call server.write-file Write a file
  return writeFile(request, target, workspaces, maxFileBytes);
}

// @unit server.read-file Read a file as raw content
async function readFile(
  request: Request,
  { workspaceId, host, path }: FileRequestTarget,
  workspaces: FileWorkspaces,
  maxFileBytes: MaxFileBytes,
): Promise<Response> {
  // @call workspace.path-locate Canonicalize the path on the host
  const located = await workspaces.locate(workspaceId, path);
  if (!located.ok) return locateError(located.reason, "not found", 404);
  const target = located.path;
  const info = await host.fs.stat(target);
  if (!info.isFile) return error("path is not a file", 400);
  if (info.size > maxFileBytes()) return error("file too large (see files.maxBytes)", 400);

  const etag = `"${info.size}-${Math.floor(info.mtimeMs)}"`;
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers: { etag } });
  }
  return new Response(await host.fs.blob(target), {
    headers: {
      "content-type": CONTENT_TYPES[extname(target).toLowerCase()] ?? "text/plain; charset=utf-8",
      etag,
      "cache-control": "no-cache",
    },
  });
}

// @unit server.write-file Write a raw file body
async function writeFile(
  request: Request,
  { workspaceId, host, path }: FileRequestTarget,
  workspaces: FileWorkspaces,
  maxFileBytes: MaxFileBytes,
): Promise<Response> {
  const declaredBytes = request.headers.get("content-length");
  if (declaredBytes !== null && Number(declaredBytes) > maxFileBytes()) {
    return error("file too large (see files.maxBytes)", 400);
  }
  // NOTE: The cap counts encoded bytes: a body of multibyte characters is larger on
  // disk than its UTF-16 length, and the raw bytes are what gets written.
  const content = new Uint8Array(await request.arrayBuffer());
  if (content.byteLength > maxFileBytes()) return error("file too large (see files.maxBytes)", 400);
  // @call workspace.path-locate Canonicalize the parent directory on the host
  const parent = await workspaces.locate(workspaceId, dirname(path));
  if (!parent.ok) {
    return locateError(parent.reason, "parent directory does not exist", 400);
  }
  let target = join(parent.path, basename(path));
  let existing: HostStat | null;
  try {
    existing = await lstatIfExists(host, target);
  } catch (failure) {
    return isPermissionError(failure)
      ? error("permission denied", 403)
      : error("path cannot be inspected", 400);
  }
  if (existing) {
    const located = await workspaces.locate(workspaceId, target);
    if (!located.ok) return locateError(located.reason, "path is a broken symlink", 400);
    target = located.path;
    if (!(await host.fs.stat(target)).isFile) return error("path is not a file", 400);
  }
  await host.fs.writeFile(target, content);
  return new Response(null, { status: 204 });
}

function locateError(reason: WorkspacePathProblem, missing: string, status: number): Response {
  if (reason === "permission") return error("permission denied", 403);
  return error(missing, status);
}

async function lstatIfExists(host: Host, path: string): Promise<HostStat | null> {
  try {
    return await host.fs.lstat(path);
  } catch (error) {
    if (fsErrorCode(error) === "ENOENT") return null;
    throw error;
  }
}

function error(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "content-type": "application/json" },
  });
}
