import {
  DEFAULT_WORKSPACE_ICON,
  expandHome,
  folderName,
  type Host,
  type HostId,
  type HostLookup,
  isAbsentError,
  isPermissionError,
  LOCAL_HOST_ID,
  newId,
  PaneAdeError,
  resolveWirePath,
  type Workspace,
  type WorkspaceLocation,
  type WorkspaceLookup,
} from "@pane-ade/core";
import { expandTilde } from "@pane-ade/core/config";
import {
  getSetting,
  type PaneAdeDatabase,
  type PaneAdeExecutor,
  setSetting,
  type WorkspaceOperation,
  type WorkspaceOperationRunner,
} from "@pane-ade/db";
import { basename, dirname, isAbsolute, resolve } from "pathe";
import {
  hostPathInWorkspace,
  locateOnHost,
  resolveInWorkspace,
  workspaceHost,
  workspaceRoot,
} from "./paths.ts";

export { FileWatcher } from "./file-watch.ts";

/** @public Exercised by the tests and the composition root. */
export {
  createWorkspaceLookup,
  locateOnHost,
  resolveInWorkspace,
} from "./paths.ts";

const ACTIVE_WORKSPACE_KEY = "activeWorkspaceId";
const RECENT_WORKSPACES_KEY = "recentWorkspaces";
/** How many removed workspace paths are remembered unless told otherwise. */
const DEFAULT_RECENT_LIMIT = 20;
const LIST_DIRS_LIMIT = 50;

/** The lock key for creating a workspace at one path on one host, before its id exists. */
function creationScope(hostId: HostId, absolute: string): string {
  return `create:${hostId}:${absolute}`;
}

function toWorkspace(row: {
  id: string;
  name: string;
  host: string;
  path: string;
  icon: string;
  created_at: number;
  updated_at: number;
}): Workspace {
  return {
    id: row.id,
    name: row.name,
    host: row.host,
    path: row.path,
    icon: row.icon,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class WorkspaceService implements WorkspaceLookup {
  private listeners = new Set<(workspaces: Workspace[]) => void>();

  constructor(
    private readonly db: PaneAdeDatabase,
    private readonly operations: WorkspaceOperationRunner,
    /** NOTE: The hosts a workspace can name; a workspace on a host that is not here cannot be opened. */
    private readonly hosts: HostLookup,
    private readonly now: () => number = Date.now,
    /** NOTE: How many removed workspace paths to remember; read at each removal so config can change it. */
    private readonly recentLimit: () => number = () => DEFAULT_RECENT_LIMIT,
    /** NOTE: The host a workspace gets when none is named; read at each add so config can change it. */
    private readonly defaultHost: () => HostId = () => LOCAL_HOST_ID,
  ) {}

  // @unit workspace.on-change Subscribe to workspace list changes and return the unsubscribe
  onChange(listener: (workspaces: Workspace[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // @unit workspace.notify Notify workspace listeners
  private async notify(): Promise<void> {
    // @call workspace.list List workspaces
    const list = await this.list();
    for (const listener of this.listeners) listener(list);
  }

  // @unit workspace.notify-after Queue one workspace notification for after the commit
  private notifyAfter(op: WorkspaceOperation): void {
    op.afterCommit("workspace", () => this.notify());
  }

  // @unit workspace.list List workspaces
  async list(): Promise<Workspace[]> {
    return this.listIn(this.db);
  }

  // @unit workspace.list-in List workspaces through an executor
  async listIn(ex: PaneAdeExecutor): Promise<Workspace[]> {
    const rows = await ex
      .selectFrom("workspaces")
      .selectAll()
      .orderBy("created_at", "asc")
      .execute();
    return rows.map(toWorkspace);
  }

  // @unit workspace.get Get one workspace
  async get(id: string): Promise<Workspace | null> {
    return this.getIn(this.db, id);
  }

  // @unit workspace.get-in Get one workspace through an executor
  async getIn(ex: PaneAdeExecutor, id: string): Promise<Workspace | null> {
    const row = await ex
      .selectFrom("workspaces")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row ? toWorkspace(row) : null;
  }

  // @unit workspace.find-by-path Find a workspace by its host and path
  async findByPath(path: string, hostId: HostId = LOCAL_HOST_ID): Promise<Workspace | null> {
    return this.findByPathIn(this.db, path, hostId);
  }

  // @unit workspace.find-by-path-in Find a workspace by its host and path through an executor
  // A path is unique per host: `/srv/app` here and on another host are two workspaces.
  async findByPathIn(
    ex: PaneAdeExecutor,
    path: string,
    hostId: HostId = LOCAL_HOST_ID,
  ): Promise<Workspace | null> {
    const row = await ex
      .selectFrom("workspaces")
      .selectAll()
      .where("host", "=", hostId)
      .where("path", "=", path)
      .executeTakeFirst();
    return row ? toWorkspace(row) : null;
  }

  // @unit workspace.add Add a workspace
  async add(path: string, hostId?: HostId): Promise<Workspace> {
    // @call workspace.ensure Ensure the workspace exists
    return (await this.ensure(path, hostId)).workspace;
  }

  // @unit workspace.ensure Add a workspace, or return the one that already has the host and path
  // Resolves the path, rejects non-directories, deduplicates by host and path,
  // and activates the first workspace automatically.
  // `created` tells the caller whether it may set the workspace up. Two
  // creates of one path on one host serialize on both, because the id does not
  // exist yet.
  async ensure(path: string, named?: HostId): Promise<{ workspace: Workspace; created: boolean }> {
    // A workspace that names no host runs on the configured default one.
    const hostId = named ?? this.defaultHost();
    const absolute = this.absolutePath(path, hostId);
    // NOTE: Reaching a host can take a login, so it is done before the write lock and the database
    // transaction are taken, not inside them.
    const host = await this.hosts.get(hostId);
    if (!host) throw new PaneAdeError(`host is not available: ${hostId}`);
    if (!(await isDirectoryOn(host, absolute))) {
      throw new PaneAdeError(`workspace path is not a directory: ${absolute}`);
    }
    return this.operations.run([creationScope(hostId, absolute)], (op) =>
      op.transaction((trx) => this.ensureIn(op, trx, absolute, hostId)),
    );
  }

  // @unit workspace.absolute-path Make the absolute path of a workspace on a host
  // `~` and a relative path mean this server's home and directory, so they only
  // make sense for the local host; another host needs a path that is absolute
  // already.
  private absolutePath(path: string, hostId: HostId): string {
    if (hostId === LOCAL_HOST_ID) return resolve(expandTilde(path));
    if (!isAbsolute(path)) {
      throw new PaneAdeError(`a workspace on host ${hostId} needs an absolute path, got: ${path}`);
    }
    return resolve(path);
  }

  // @unit workspace.ensure-in Add a workspace, or return the existing one, in the caller's transaction
  async ensureIn(
    op: WorkspaceOperation,
    ex: PaneAdeExecutor,
    path: string,
    hostId: HostId = LOCAL_HOST_ID,
  ): Promise<{ workspace: Workspace; created: boolean }> {
    const absolute = this.absolutePath(path, hostId);
    const host = await this.hosts.get(hostId);
    if (!host) throw new PaneAdeError(`host is not available: ${hostId}`);
    if (!(await isDirectoryOn(host, absolute))) {
      throw new PaneAdeError(`workspace path is not a directory: ${absolute}`);
    }
    // @call workspace.find-by-path-in Find existing workspace
    const existing = await this.findByPathIn(ex, absolute, hostId);
    if (existing) return { workspace: existing, created: false };

    const now = this.now();
    const workspace: Workspace = {
      id: newId("ws"),
      name: folderName(absolute),
      host: hostId,
      path: absolute,
      icon: DEFAULT_WORKSPACE_ICON,
      createdAt: now,
      updatedAt: now,
    };
    await ex
      .insertInto("workspaces")
      .values({
        id: workspace.id,
        name: workspace.name,
        host: workspace.host,
        path: workspace.path,
        created_at: now,
        updated_at: now,
      })
      .execute();
    if ((await this.getActiveIdIn(ex)) === null) {
      // @call workspace.activate-in Activate first workspace
      await this.activateIn(op, ex, workspace.id);
    }
    // @call workspace.recent-in Forget the folder: it is a workspace again
    const recent = await this.recentIn(ex);
    if (recent.some((entry) => sameFolder(entry, hostId, absolute))) {
      await setSetting(
        ex,
        RECENT_WORKSPACES_KEY,
        recent.filter((entry) => !sameFolder(entry, hostId, absolute)),
      );
    }
    // @call workspace.notify-after Queue the workspace change
    this.notifyAfter(op);
    return { workspace, created: true };
  }

  // @unit workspace.rename Name a workspace, or give it back its folder name
  // A null name restores the folder name the workspace started with.
  async rename(id: string, name: string | null): Promise<Workspace> {
    return this.operations.run([id], (op) =>
      op.transaction(async (trx) => {
        // @call workspace.get-in Load workspace
        const workspace = await this.getIn(trx, id);
        if (!workspace) throw new PaneAdeError(`workspace not found: ${id}`);
        const next = name ?? folderName(workspace.path);
        await trx
          .updateTable("workspaces")
          .set({ name: next, updated_at: this.now() })
          .where("id", "=", id)
          .execute();
        // @call workspace.notify-after Queue the workspace change
        this.notifyAfter(op);
        return { ...workspace, name: next };
      }),
    );
  }

  // @unit workspace.set-icon Give a workspace the icon it shows on the bar
  // The caller checks the icon is one of `WORKSPACE_ICONS` (the protocol does).
  async setIcon(id: string, icon: string): Promise<Workspace> {
    return this.operations.run([id], (op) =>
      op.transaction(async (trx) => {
        // @call workspace.get-in Load workspace
        const workspace = await this.getIn(trx, id);
        if (!workspace) throw new PaneAdeError(`workspace not found: ${id}`);
        await trx
          .updateTable("workspaces")
          .set({ icon, updated_at: this.now() })
          .where("id", "=", id)
          .execute();
        // @call workspace.notify-after Queue the workspace change
        this.notifyAfter(op);
        return { ...workspace, icon };
      }),
    );
  }

  // @unit workspace.remove-in Remove a workspace in the caller's transaction
  // The only way to remove one. Its surface and panes are not deleted here (this package does not
  // know the layout tables): the application removes the surface in the same transaction, after
  // the pane close hooks ran, so a removal cannot be made from this service alone.
  async removeIn(op: WorkspaceOperation, ex: PaneAdeExecutor, id: string): Promise<void> {
    // @call workspace.get-in Read the path before the row goes
    const removed = await this.getIn(ex, id);
    await ex.deleteFrom("workspaces").where("id", "=", id).execute();
    if (removed) {
      // @call workspace.recent-in Remember the removed folder, newest first
      const recent = await this.recentIn(ex);
      await setSetting(
        ex,
        RECENT_WORKSPACES_KEY,
        rememberFolder(recent, { host: removed.host, path: removed.path }, this.recentLimit()),
      );
    }
    if ((await this.getActiveIdIn(ex)) === id) {
      // @call workspace.list-in List remaining workspaces
      const remaining = await this.listIn(ex);
      await setSetting(ex, ACTIVE_WORKSPACE_KEY, remaining[0]?.id ?? null);
    }
    // @call workspace.notify-after Queue the workspace change
    this.notifyAfter(op);
  }

  // @unit workspace.complete-dirs Complete a typed folder path on a host
  // Without a host, the one a new workspace would get.
  async listDirs(partial: string, hostId?: HostId): Promise<string[]> {
    const id = hostId ?? this.defaultHost();
    const host = await this.hosts.get(id);
    if (!host) throw new PaneAdeError(`host is not available: ${id}`);
    // @call workspace.list-dirs Complete the path
    return listDirsOn(host, partial);
  }

  // @unit workspace.recent List the folders of removed workspaces on a host
  // Newest first, only those still directories there, so a deleted folder does not
  // linger as a row that cannot be added. Without a host, the one a new workspace
  // would get.
  async recent(hostId?: HostId): Promise<string[]> {
    const id = hostId ?? this.defaultHost();
    const host = await this.hosts.get(id);
    if (!host) throw new PaneAdeError(`host is not available: ${id}`);
    const paths = (await this.recentIn(this.db)).filter((entry) => entry.host === id);
    const present = await Promise.all(paths.map((entry) => isDirectoryOn(host, entry.path)));
    return paths.filter((_, index) => present[index]).map((entry) => entry.path);
  }

  // @unit workspace.recent-in Read the remembered removed-workspace folders
  private async recentIn(ex: PaneAdeExecutor): Promise<RecentFolder[]> {
    return getSetting<RecentFolder[]>(ex, RECENT_WORKSPACES_KEY, []);
  }

  // @unit workspace.activate Activate a workspace
  async activate(id: string): Promise<void> {
    return this.operations.run([id], (op) => op.transaction((trx) => this.activateIn(op, trx, id)));
  }

  // @unit workspace.activate-in Activate a workspace in the caller's transaction
  async activateIn(op: WorkspaceOperation, ex: PaneAdeExecutor, id: string): Promise<void> {
    // @call workspace.get-in Load workspace
    const workspace = await this.getIn(ex, id);
    if (!workspace) throw new PaneAdeError(`workspace not found: ${id}`);
    await setSetting(ex, ACTIVE_WORKSPACE_KEY, id);
    // @call workspace.notify-after Queue the workspace change
    this.notifyAfter(op);
  }

  // @unit workspace.get-active-id Read the active workspace id
  async getActiveId(): Promise<string | null> {
    return this.getActiveIdIn(this.db);
  }

  // @unit workspace.get-active-id-in Read the active workspace id through an executor
  async getActiveIdIn(ex: PaneAdeExecutor): Promise<string | null> {
    return getSetting<string | null>(ex, ACTIVE_WORKSPACE_KEY, null);
  }

  // @unit workspace.get-active Get the active workspace
  async getActive(): Promise<Workspace | null> {
    // @call workspace.get-active-id Read active id
    const id = await this.getActiveId();
    // @call workspace.get Load active workspace
    return id ? this.get(id) : null;
  }

  // @unit workspace.path-host Read the host a workspace runs on
  async host(workspaceId: string): Promise<Host> {
    // @call workspace.host Find the host
    return workspaceHost(this, this.hosts, workspaceId);
  }

  // @unit workspace.path-root Read the canonical root of one workspace
  async root(workspaceId: string): Promise<string> {
    // @call workspace.root Canonicalize the workspace root
    return workspaceRoot(this, this.hosts, workspaceId);
  }

  // @unit workspace.path-resolve Resolve a path from the workspace root
  async resolve(workspaceId: string, path: string): Promise<string> {
    // @call workspace.resolve-path Resolve the path against the root
    return resolveInWorkspace(this, this.hosts, workspaceId, path);
  }

  // @unit workspace.path-host-path Read the absolute path a request names on the workspace's host
  async hostPath(workspaceId: string, requested: string): Promise<{ host: Host; path: string }> {
    // @call workspace.host-path Expand and check the requested path
    return hostPathInWorkspace(this, this.hosts, workspaceId, requested);
  }

  // @unit workspace.path-locate Canonicalize an absolute path on the workspace's host
  async locate(workspaceId: string, path: string): Promise<WorkspaceLocation> {
    // @call workspace.host Find the host
    const host = await workspaceHost(this, this.hosts, workspaceId);
    // @call workspace.locate-path Canonicalize the path
    return locateOnHost(host, path);
  }
}

/** Whether `path` is a directory on `host`; a path that cannot be read is not one. */
async function isDirectoryOn(host: Host, path: string): Promise<boolean> {
  try {
    return (await host.fs.stat(path)).isDirectory;
  } catch (error) {
    // NOTE: A host that fails (a lost link) is an error, not a folder that is not there.
    if (isAbsentError(error) || isPermissionError(error)) return false;
    throw error;
  }
}

interface RecentFolder {
  host: HostId;
  path: string;
}

function sameFolder(entry: RecentFolder, host: HostId, path: string): boolean {
  return entry.host === host && entry.path === path;
}

/**
 * NOTE: Puts a folder first in the remembered list. Each host keeps its own newest `limit`
 * folders, so a busy host does not push another's out.
 */
function rememberFolder(
  recent: readonly RecentFolder[],
  folder: RecentFolder,
  limit: number,
): RecentFolder[] {
  const others = recent.filter((entry) => !sameFolder(entry, folder.host, folder.path));
  const next = [folder, ...others];
  const seen = new Map<HostId, number>();
  return next.filter((entry) => {
    const count = (seen.get(entry.host) ?? 0) + 1;
    seen.set(entry.host, count);
    return count <= limit;
  });
}

// @unit workspace.list-dirs Complete a typed path with the folders under it on a host
// A trailing slash lists that folder's children; otherwise the last segment
// is a case-insensitive prefix of the children of its parent. `~` is the host's
// home. Hidden folders show only when the segment starts with a dot. Names
// only, never contents. A folder that does not exist answers with nothing (the
// user is still typing); any other failure, such as a permission error or a
// host that cannot be reached, propagates.
/** @public */
export async function listDirsOn(host: Host, partial: string): Promise<string[]> {
  const text = partial.trim() === "" ? "~/" : partial.trim();
  const typed = expandHome(text, host.home);
  const listsChildren = text.endsWith("/");
  const parent = resolve(listsChildren ? typed : dirname(typed));
  const prefix = listsChildren ? "" : basename(typed).toLowerCase();
  try {
    const entries = await host.fs.readdir(parent);
    const named = entries
      .filter((entry) => entry.name.toLowerCase().startsWith(prefix))
      .filter((entry) => !entry.name.startsWith(".") || prefix.startsWith("."))
      .sort((a, b) => a.name.localeCompare(b.name));
    const folders: string[] = [];
    for (const entry of named) {
      // A link counts as a folder when it leads to one.
      if (
        entry.isDirectory ||
        (entry.isSymlink && (await isDirectoryOn(host, resolveWirePath(parent, entry.name))))
      ) {
        folders.push(resolveWirePath(parent, entry.name));
      }
      if (folders.length >= LIST_DIRS_LIMIT) break;
    }
    return folders;
  } catch (error) {
    if (isAbsentError(error)) return [];
    throw error;
  }
}
