import { posix } from "node:path";
import {
  errorMessage,
  type Host,
  type HostWatch,
  isAbsentError,
  PaneAdeError,
} from "@pane-ade/core";
import { type ConfigLayer, parseConfigText, WORKSPACE_CONFIG_FILES } from "@pane-ade/core/config";
import { createLogger } from "@pane-ade/core/logger";

const log = createLogger("config");

const WORKSPACE_DEBOUNCE_MS = 120;

/** Where the active workspace's config files are: its root, on the host it runs on. */
export interface WorkspaceConfigTarget {
  readonly host: Host;
  readonly root: string;
}

/** Runs `run` after `ms`, unless the returned cancel is called first. Tests inject their own. */
export type ScheduleReread = (run: () => Promise<void>, ms: number) => () => void;

export const scheduleWithTimer: ScheduleReread = (run, ms) => {
  const handle = setTimeout(() => {
    run().catch((error: unknown) =>
      log.warn(`workspace config re-read failed: ${errorMessage(error)}`),
    );
  }, ms);
  return () => clearTimeout(handle);
};

/** The workspace config files as read: their layers in merge order, or why they could not be. */
export interface WorkspaceRead {
  readonly layers: readonly ConfigLayer[];
  readonly error: string | undefined;
}

// @unit config.read-workspace-file Read one workspace config file through the workspace's host
// A missing file is no layer; an unreadable or invalid one is an error naming the file.
async function readWorkspaceFile(
  target: WorkspaceConfigTarget,
  file: string,
): Promise<ConfigLayer | undefined> {
  const path = posix.join(target.root, file);
  let bytes: Uint8Array;
  try {
    bytes = await target.host.fs.readFile(path);
  } catch (error) {
    if (isAbsentError(error)) return undefined;
    throw new PaneAdeError(`cannot read config file ${path}: ${errorMessage(error)}`);
  }
  // @call core.parse-config-text Parse the workspace config file
  return { raw: parseConfigText(new TextDecoder().decode(bytes), path), source: path };
}

// @unit config.read-workspace-files Read the workspace config files in a workspace root
// The files are read at once through the workspace's host, so a workspace over SSH has
// one too; the layers keep the merge order of `WORKSPACE_CONFIG_FILES`.
async function readWorkspaceFiles(target: WorkspaceConfigTarget): Promise<WorkspaceRead> {
  try {
    // @call config.read-workspace-file Read each file
    const read = await Promise.all(
      WORKSPACE_CONFIG_FILES.map((file) => readWorkspaceFile(target, file)),
    );
    return { layers: read.filter((layer) => layer !== undefined), error: undefined };
  } catch (error) {
    return { layers: [], error: errorMessage(error) };
  }
}

function closeWatch(watch: HostWatch): void {
  Promise.resolve(watch.close()).catch((error: unknown) => {
    log.debug(`closing the workspace config watch failed: ${errorMessage(error)}`);
  });
}

// @unit config.follow-workspace Follow one workspace's config files while it is active
// It reads the files once and on every edit to either, and hands each read to `onRead`.
// The root is watched, not the files: a file that does not exist yet can appear, and a
// tool that saves by renaming replaces the inode. A root that cannot be watched still
// has its files read once. Once ended, a read still in flight is dropped.
export class WorkspaceConfigFollow {
  private ended = false;
  private watch: HostWatch | undefined;
  private cancelReread: (() => void) | undefined;

  constructor(
    private readonly target: WorkspaceConfigTarget,
    private readonly onRead: (read: WorkspaceRead) => void,
    private readonly schedule: ScheduleReread = scheduleWithTimer,
  ) {}

  async start(): Promise<void> {
    // @call config.watch-workspace-root Watch the root for edits
    await this.watchRoot();
    await this.read();
  }

  end(): void {
    this.ended = true;
    this.cancelReread?.();
    if (this.watch) closeWatch(this.watch);
    this.watch = undefined;
  }

  private async read(): Promise<void> {
    // @call config.read-workspace-files Read the files
    const read = await readWorkspaceFiles(this.target);
    if (!this.ended) this.onRead(read);
  }

  // @unit config.watch-workspace-root Watch a workspace root for edits to its config files
  private async watchRoot(): Promise<void> {
    const onChange = (name: string | null): void => {
      if (name !== null && !WORKSPACE_CONFIG_FILES.includes(name)) return;
      this.cancelReread?.();
      this.cancelReread = this.schedule(() => this.read(), WORKSPACE_DEBOUNCE_MS);
    };
    let watch: HostWatch;
    try {
      watch = await this.target.host.fs.watch(this.target.root, { onChange });
    } catch (error) {
      log.info(`not watching the workspace config in ${this.target.root}: ${errorMessage(error)}`);
      return;
    }
    if (this.ended) closeWatch(watch);
    else this.watch = watch;
  }
}
