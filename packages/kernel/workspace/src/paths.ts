import {
  expandHome,
  type Host,
  type HostFs,
  type HostLookup,
  isAbsentError,
  isPermissionError,
  PaneAdeError,
  type Workspace,
  type WorkspaceLocation,
  type WorkspaceLookup,
} from "@pane-ade/core";
import { basename, dirname, isAbsolute, join, resolve } from "pathe";

type WorkspaceSource = Pick<WorkspaceLookup, "list" | "get" | "getActiveId">;

// @unit workspace.realpath-existing-prefix Canonicalize a path whose tail may not exist yet
// Resolves symlinks in the deepest ancestor that exists and re-appends
// the rest, so a file the pane is about to create lands at its real location.
async function realpathOfExistingPrefix(fs: HostFs, path: string): Promise<string> {
  const tail: string[] = [];
  let current = path;
  for (;;) {
    try {
      return join(await fs.realpath(current), ...tail.reverse());
    } catch (error) {
      // NOTE: Only "nothing there" moves up a folder; a host that fails (a lost link) is not a missing one.
      if (!isAbsentError(error)) throw error;
      const parent = dirname(current);
      if (parent === current) return path;
      tail.push(basename(current));
      current = parent;
    }
  }
}

// @unit workspace.host Read the host a workspace runs on
// A workspace whose host is not configured is an error the caller sees, not a
// fall back to this machine: acting on the wrong machine's files is worse than
// refusing.
export async function workspaceHost(
  workspaces: Pick<WorkspaceLookup, "get">,
  hosts: HostLookup,
  workspaceId: string,
): Promise<Host> {
  return (await workspaceOnHost(workspaces, hosts, workspaceId)).host;
}

/** A workspace together with its host, read once. */
async function workspaceOnHost(
  workspaces: Pick<WorkspaceLookup, "get">,
  hosts: HostLookup,
  workspaceId: string,
): Promise<{ workspace: Workspace; host: Host }> {
  const workspace = await workspaces.get(workspaceId);
  if (!workspace) throw new PaneAdeError(`unknown workspace: ${workspaceId}`);
  const host = await hosts.get(workspace.host);
  if (!host) throw new PaneAdeError(`host is not available: ${workspace.host}`);
  return { workspace, host };
}

// @unit workspace.resolve-path Resolve a path against a workspace root
// A relative path starts at the root; an absolute path or a `..` leaves it. The
// workspace is where relative paths start, not a boundary, so nothing is
// refused. The deepest existing ancestor is canonicalized on the workspace's
// host, so a symlink resolves to its target and a tail that does not exist yet
// stays at its resolved location for the caller to create.
export async function resolveInWorkspace(
  workspaces: Pick<WorkspaceLookup, "get">,
  hosts: HostLookup,
  workspaceId: string,
  path: string,
): Promise<string> {
  const { workspace, host } = await workspaceOnHost(workspaces, hosts, workspaceId);
  const root = await canonicalRoot(host, workspace);
  return realpathOfExistingPrefix(host.fs, resolve(root, path));
}

// @unit workspace.root Read the canonical root of one workspace
export async function workspaceRoot(
  workspaces: Pick<WorkspaceLookup, "get">,
  hosts: HostLookup,
  workspaceId: string,
): Promise<string> {
  const { workspace, host } = await workspaceOnHost(workspaces, hosts, workspaceId);
  return canonicalRoot(host, workspace);
}

async function canonicalRoot(host: Host, workspace: Workspace): Promise<string> {
  try {
    return await host.fs.realpath(workspace.path);
  } catch (error) {
    if (!isAbsentError(error)) throw error;
    throw new PaneAdeError(`workspace root is missing: ${workspace.path}`);
  }
}

// @unit workspace.locate-path Canonicalize an absolute path on a host
// A missing path and a permission failure are different answers, so a route can
// report the right one. Any path the host can reach is allowed: a workspace
// is a root for relative paths, config and cwd, not a boundary for files.
export async function locateOnHost(host: Host, path: string): Promise<WorkspaceLocation> {
  try {
    return { ok: true, path: await host.fs.realpath(path) };
  } catch (failure) {
    if (isPermissionError(failure)) return { ok: false, reason: "permission" };
    // NOTE: A host that fails (a lost link) is an error, not a path that is missing.
    if (isAbsentError(failure)) return { ok: false, reason: "missing" };
    throw failure;
  }
}

// @unit workspace.host-path Read the absolute path a request names on a workspace's host
// The one place a requested path becomes a host path: `~` is the host's home, and a
// path that is still relative is refused, so a route never guesses a directory.
export async function hostPathInWorkspace(
  workspaces: Pick<WorkspaceLookup, "get">,
  hosts: HostLookup,
  workspaceId: string,
  requested: string,
): Promise<{ host: Host; path: string }> {
  // @call workspace.host Find the host
  const host = await workspaceHost(workspaces, hosts, workspaceId);
  const expanded = expandHome(requested, host.home);
  if (!isAbsolute(expanded)) throw new PaneAdeError("path must be absolute");
  return { host, path: resolve(expanded) };
}

// @unit workspace.create-lookup Build the one lookup and guard over a workspace source
// The workspace service delegates to the same functions; tests and
// composition use this to get the identical guard without a database. It is
// not a middle man: `list`, `get` and `getActiveId` pass through, but `host`, `root` and
// `resolve` act on the workspace's host, which the bare source cannot.
/** @public Exercised by the tests and the composition root. */
export function createWorkspaceLookup(source: WorkspaceSource, hosts: HostLookup): WorkspaceLookup {
  return {
    list: () => source.list(),
    get: (id) => source.get(id),
    getActiveId: () => source.getActiveId(),
    host: (workspaceId) => workspaceHost(source, hosts, workspaceId),
    root: (workspaceId) => workspaceRoot(source, hosts, workspaceId),
    resolve: (workspaceId, path) => resolveInWorkspace(source, hosts, workspaceId, path),
    hostPath: (workspaceId, requested) =>
      hostPathInWorkspace(source, hosts, workspaceId, requested),
    locate: async (workspaceId, path) =>
      locateOnHost(await workspaceHost(source, hosts, workspaceId), path),
  };
}
