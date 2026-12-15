import type { Host } from "./host.ts";
import type { Workspace } from "./schema.ts";

/*
 * NOTE: The one workspace lookup and path guard the server hands around.
 *
 * Read the workspaces and resolve paths through them without reaching around
 * the kernel. The implementation is the kernel's workspace service; a pane
 * only sees this shape. A workspace is a root for relative paths, config and cwd;
 * an absolute path is not confined to one, so the interface exposes decisions,
 * never fs calls.
 */

export type WorkspacePathProblem = "missing" | "permission";

export type WorkspaceLocation =
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly reason: WorkspacePathProblem };

export interface WorkspaceLookup {
  list(): Promise<readonly Workspace[]>;
  get(id: string): Promise<Workspace | null>;
  getActiveId(): Promise<string | null>;
  /**
   * The host one workspace runs on: where its files are and its processes start.
   * Throws when the workspace is unknown or its host is not configured.
   */
  host(workspaceId: string): Promise<Host>;
  /** The canonical root of one workspace, on its host. Throws when the workspace is unknown. */
  root(workspaceId: string): Promise<string>;
  /** The canonical path of a path resolved from the workspace root; an absolute path or `..` may leave it. */
  resolve(workspaceId: string, path: string): Promise<string>;
  /**
   * The canonical path of an absolute path on the workspace's host, whether or not the
   * workspace contains it. Throws when the workspace is unknown or its host is not configured.
   */
  locate(workspaceId: string, path: string): Promise<WorkspaceLocation>;
  /**
   * The workspace's host and the absolute path a request names on it: a leading `~` is that
   * host's home, not this server's. A relative path has no directory to start from here
   * (a workspace is not a boundary, and a host is not this machine), so it is refused. Throws
   * when the workspace is unknown, its host is not configured, or the path is relative.
   */
  hostPath(workspaceId: string, requested: string): Promise<{ host: Host; path: string }>;
}
