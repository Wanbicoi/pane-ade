import { apiError, fileContentUrl } from "@pane-ade/ui";

/** NOTE: The workspace names the host whose file this is, so a read or write cannot go without one. */
function inWorkspace(workspaceId: string | null): string {
  if (workspaceId === null) throw new Error("no workspace is open");
  return workspaceId;
}

// @unit editor.read-file Read a file as raw content
export async function readFile(
  path: string,
  workspaceId: string | null,
  signal?: AbortSignal,
): Promise<string> {
  // @call server.read-file Serve the file bytes
  const response = await fetch(
    fileContentUrl(path, inWorkspace(workspaceId)),
    signal ? { signal } : undefined,
  );
  if (!response.ok) throw new Error(await apiError(response, `read failed: ${path}`));
  return response.text();
}

// @unit editor.write-file Write a file from a raw body
export async function writeFile(
  path: string,
  content: string,
  workspaceId: string | null,
): Promise<void> {
  // @call server.write-file Store the file bytes
  const response = await fetch(fileContentUrl(path, inWorkspace(workspaceId)), {
    method: "PUT",
    headers: { "content-type": "text/plain; charset=utf-8" },
    body: content,
  });
  if (!response.ok) throw new Error(await apiError(response, `write failed: ${path}`));
}
