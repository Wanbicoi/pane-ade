// @unit ui.api-error Extract an HTTP error message
// Only the data plane uses HTTP now; control-plane errors arrive as
// JSON-RPC error replies and are handled by the RPC client.
export async function apiError(response: Response, fallback: string): Promise<string> {
  return (await response.json().catch(() => ({}))).error ?? fallback;
}

// @unit ui.file-content-url Build the file content URL for a path in a workspace
// The workspace decides which host's file the path names, so the same path on
// two hosts is two files.
export function fileContentUrl(path: string, workspaceId: string): string {
  const params = new URLSearchParams({ workspace: workspaceId, path });
  return `/api/file?${params.toString()}`;
}
