import type { Workspace } from "@pane-ade/core";
import type {
  CommandRunner,
  PaneHttpRequest,
  PaneHttpResponse,
  ServiceConsumer,
  ServiceEndpoint,
} from "@pane-ade/sdk/server";

export interface ServiceGateway {
  /** `consumer` is the pane process asking, for a service that keeps state per caller. */
  endpoint(serviceId: string, consumer?: ServiceConsumer): ServiceEndpoint | undefined;
}

export interface ServiceDeclaration {
  provides: readonly string[];
  requires: readonly string[];
}

export interface PaneBridge {
  listWorkspaces(): Promise<readonly Workspace[]>;
  /** Resolve a path from the workspace root; an absolute path or `..` may leave it. */
  resolveInWorkspace(workspaceId: string, path: string): Promise<string>;
  /** The absolute path of the system database file, which a pane may open for reading. */
  systemDatabasePath(): Promise<string>;
}

export type PanePackageStatus = "starting" | "running" | "failed" | "stopped";

type TimerHandle = ReturnType<typeof setTimeout>;

export interface PaneTimer {
  set(callback: () => void, ms: number): TimerHandle;
  clear(handle: TimerHandle): void;
}

export interface SupervisedPane {
  readonly id: string;
  status(): PanePackageStatus;
  ready(): Promise<void>;
  call(method: string, params: unknown): Promise<unknown>;
  http(request: PaneHttpRequest): Promise<PaneHttpResponse>;
  paneClosed(paneId: string): void;
  /** Stop the child and start a fresh one, as after a code change. Resets crash history. */
  restart(): Promise<void>;
  onPublish(handler: (method: string, params: unknown) => void): () => void;
  /**
   * A service this child serves, as an endpoint the kernel can call. Calls fail
   * fast with PROVIDER_UNAVAILABLE while the child is down; subscriptions are
   * re-established after a restart and `onResync` fires so consumers refetch.
   */
  serviceEndpoint(
    serviceId: string,
  ): ServiceEndpoint & { onResync(handler: () => void): () => void };
  setConfig(section: unknown): void;
  dispose(): Promise<void>;
}

export interface SuperviseOptions {
  id: string;
  /** Starts the program instead of `selfCommand()`; a test names a stand-in. */
  self?: readonly string[];
  config?: unknown;
  serverEntry: string;
  dataDir: string;
  cwd: string;
  /** The user pane's own folder, which the child reads as PANE_ADE_PANE_DIR. */
  paneDir?: string;
  /** NOTE: Resolved lazily: the app binds workspaces after the services exist. */
  bridge: () => Promise<PaneBridge>;
  declared?: ServiceDeclaration;
  /** Resolved lazily, like `bridge`. Absent means the kernel serves no services to this child. */
  services?: () => Promise<ServiceGateway>;
  startupTimeoutMs?: number;
  maxRestarts?: number;
  windowMs?: number;
  backoffMs?: number;
  now: () => number;
  timer?: PaneTimer;
  env: Readonly<Record<string, string | undefined>>;
  runner: CommandRunner;
}
