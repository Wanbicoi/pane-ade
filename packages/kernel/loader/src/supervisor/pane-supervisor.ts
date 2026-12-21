import type { PaneHttpRequest, PaneHttpResponse } from "@pane-ade/sdk/server";
import { expectedFailureIn } from "../expected-failure.ts";
import { paneLog } from "../pane-log.ts";
import {
  paneFailedParams,
  paneHttpResponseSchema,
  paneLogParams,
  panePublishParams,
  paneReadyParams,
  parseProtocolPayload,
  serviceEventParams,
  workspaceResolveParams,
} from "../protocol.ts";
import { PROVIDER_UNAVAILABLE, RpcError, type RpcPeer } from "../rpc.ts";
import { killChild, type SpawnedChild, spawnChild } from "./child.ts";
import { CrashWindow } from "./crash-window.ts";
import { PaneLifecycle } from "./lifecycle.ts";
import { ProviderSubscriptions } from "./provider-subscriptions.ts";
import { type ConsumerServiceGateway, createServiceGateway } from "./service-gateway.ts";
import type {
  PanePackageStatus,
  PaneTimer,
  ServiceDeclaration,
  SupervisedPane,
  SuperviseOptions,
} from "./types.ts";

const REAL_TIMER: PaneTimer = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (handle) => clearTimeout(handle),
};

/*
 * One supervised pane. Status and readiness live in the lifecycle, crash
 * history in the crash window, the two subscription directions in their own
 * modules, and process spawning in `child.ts`.
 */
export class PaneSupervisor implements SupervisedPane {
  readonly id: string;
  private readonly options: SuperviseOptions;
  private readonly declared: ServiceDeclaration;
  private readonly lifecycle: PaneLifecycle;
  private readonly crashes: CrashWindow;
  private readonly gateway: ConsumerServiceGateway;
  private readonly subscriptions: ProviderSubscriptions;
  private readonly publishHandlers = new Set<(method: string, params: unknown) => void>();
  private readonly resyncHandlers = new Set<() => void>();
  private readonly windowMs: number;
  private readonly timer: PaneTimer;
  private proc: Bun.Subprocess | null = null;
  private peer: RpcPeer | null = null;
  private stopping = false;
  /** NOTE: True while `restart()` is killing the old child, so its exit is not a crash. */
  private restarting = false;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private latestConfig: { section: unknown } | null;

  constructor(options: SuperviseOptions) {
    this.options = options;
    this.id = options.id;
    this.windowMs = options.windowMs ?? 60_000;
    this.timer = options.timer ?? REAL_TIMER;
    this.declared = options.declared ?? { provides: [], requires: [] };
    const callable = new Set(this.declared.requires);
    this.lifecycle = new PaneLifecycle({
      id: options.id,
      // The first start of a new pane-ade binary can be slow (over 8 s on Windows once), and a pane
      // that misses this stays unloaded until the next restart, so it allows for that.
      startupTimeoutMs: options.startupTimeoutMs ?? 30_000,
      killChild: () => this.kill(),
    });
    this.crashes = new CrashWindow({
      maxRestarts: options.maxRestarts ?? 5,
      windowMs: this.windowMs,
      backoffMs: options.backoffMs ?? 250,
      now: options.now,
    });
    this.gateway = createServiceGateway({
      id: options.id,
      callable,
      ...(options.services ? { services: options.services } : {}),
      getPeer: () => this.peer,
    });
    this.subscriptions = new ProviderSubscriptions({
      id: options.id,
      getPeer: () => this.peer,
    });
    this.latestConfig = options.config === undefined ? null : { section: options.config };
  }

  start(): this {
    this.lifecycle.armReady();
    this.spawn();
    return this;
  }

  status(): PanePackageStatus {
    return this.lifecycle.state;
  }

  ready(): Promise<void> {
    return this.lifecycle.ready();
  }

  // A method's expected failure (a 400 with its message) is not a server bug; see expected-failure.ts.
  async call(method: string, params: unknown): Promise<unknown> {
    try {
      return await this.requirePeer().call("pane.call", { method, params });
    } catch (error) {
      throw expectedFailureIn(error);
    }
  }

  async http(request: PaneHttpRequest): Promise<PaneHttpResponse> {
    return parseProtocolPayload(
      "pane.http",
      paneHttpResponseSchema,
      await this.requirePeer().call("pane.http", { request }),
    );
  }

  paneClosed(paneId: string): void {
    this.peer?.notify("pane.closed", { paneId });
  }

  async restart(): Promise<void> {
    if (this.stopping) throw new RpcError(`${this.id} is stopped`);
    this.restarting = true;
    try {
      if (this.restartTimer) this.timer.clear(this.restartTimer);
      this.restartTimer = null;
      this.crashes.reset();
      await this.kill();
      this.lifecycle.markStarting();
      this.lifecycle.armReady();
      this.spawn();
    } finally {
      this.restarting = false;
    }
    await this.lifecycle.ready();
  }

  onPublish(handler: (method: string, params: unknown) => void): () => void {
    this.publishHandlers.add(handler);
    return () => this.publishHandlers.delete(handler);
  }

  setConfig(section: unknown): void {
    this.latestConfig = { section };
    this.peer?.notify("pane.config", this.latestConfig);
  }

  serviceEndpoint(serviceId: string): ReturnType<SupervisedPane["serviceEndpoint"]> {
    const live = (): RpcPeer => {
      if (this.lifecycle.state !== "running" || this.peer === null) {
        throw new RpcError(`service "${serviceId}" is not available`, PROVIDER_UNAVAILABLE, {
          kind: "ProviderUnavailable",
          service: serviceId,
        });
      }
      return this.peer;
    };
    return {
      call: async (method, params, signal) =>
        live().call(
          "pane.service.call",
          { service: serviceId, method, params },
          signal ? { signal } : {},
        ),
      subscribe: (event, handler) => {
        const subscription = this.subscriptions.add(serviceId, event, handler);
        if (this.lifecycle.state === "running") this.subscriptions.attach(subscription);
        return () => this.subscriptions.remove(subscription);
      },
      onResync: (handler) => {
        this.resyncHandlers.add(handler);
        return () => this.resyncHandlers.delete(handler);
      },
    };
  }

  async dispose(): Promise<void> {
    this.stopping = true;
    if (this.restartTimer) this.timer.clear(this.restartTimer);
    this.lifecycle.clearStartupTimer();
    const current = this.peer;
    if (current && this.lifecycle.state === "running") {
      await Promise.race([
        current.call("pane.shutdown").catch(() => {}),
        new Promise((resolve) => this.timer.set(() => resolve(undefined), 1000)),
      ]);
    }
    await this.kill();
    this.lifecycle.markStopped();
  }

  private spawn(): void {
    const child = spawnChild({
      id: this.id,
      ...(this.options.self ? { self: this.options.self } : {}),
      serverEntry: this.options.serverEntry,
      dataDir: this.options.dataDir,
      cwd: this.options.cwd,
      ...(this.options.paneDir ? { paneDir: this.options.paneDir } : {}),
      env: this.options.env,
      config: this.latestConfig,
      runner: this.options.runner,
      onRequest: (method, params, signal) => this.handleRequest(method, params, signal),
      onPush: (method, params) => this.handlePush(method, params),
      onExit: (exited, code) => this.handleExit(exited, code),
    });
    this.proc = child.proc;
    this.peer = child.peer;
  }

  private async handleRequest(
    method: string,
    params: unknown,
    signal: AbortSignal,
  ): Promise<unknown> {
    if (method.startsWith("kernel.service.")) {
      return this.gateway.handleRequest(method, params, signal);
    }
    const bridge = await this.options.bridge();
    if (method === "kernel.workspaces.list") return bridge.listWorkspaces();
    if (method === "kernel.database.system") return bridge.systemDatabasePath();
    if (method === "kernel.workspaces.resolve") {
      const { workspaceId, path } = parseProtocolPayload(method, workspaceResolveParams, params);
      return bridge.resolveInWorkspace(workspaceId, path);
    }
    throw new RpcError(`unknown kernel method ${method}`, -32601);
  }

  private handlePush(method: string, params: unknown): void {
    if (method === "pane.ready") {
      const { provides } = parseProtocolPayload(method, paneReadyParams, params);
      this.handleReady(provides);
    } else if (method === "pane.service.event") {
      const { subscription, payload } = parseProtocolPayload(method, serviceEventParams, params);
      this.subscriptions.handleEvent(subscription, payload);
    } else if (method === "pane.failed") {
      const { message } = parseProtocolPayload(method, paneFailedParams, params);
      this.lifecycle.fail(`failed to start: ${message}`);
    } else if (method === "pane.publish") {
      const { method: name, params: payload } = parseProtocolPayload(
        method,
        panePublishParams,
        params,
      );
      for (const handler of this.publishHandlers) handler(name, payload);
    } else if (method === "pane.log") {
      const { level, message, fields } = parseProtocolPayload(method, paneLogParams, params);
      paneLog(this.id)[level](message, ...(fields ? [fields] : []));
    }
  }

  private handleReady(provides: readonly string[] | undefined): void {
    const served = [...(provides ?? [])].sort().join(",");
    const wanted = [...this.declared.provides].sort().join(",");
    if (served !== wanted) {
      this.lifecycle.fail(
        `serves [${served}] but its manifest declares provides [${wanted}]; they must match`,
      );
      void this.kill();
      return;
    }
    const starts = this.lifecycle.markRunning();
    this.subscriptions.attachAll();
    if (starts > 1) for (const handler of this.resyncHandlers) handler();
  }

  private handleExit(child: SpawnedChild, code: number): void {
    if (this.proc === child.proc) {
      this.gateway.reset();
      this.subscriptions.clearRemote();
      this.proc = null;
      this.peer = null;
    }
    if (this.restarting) return;
    if (this.stopping) {
      this.lifecycle.markStopped();
      return;
    }
    if (this.lifecycle.state === "failed") return;
    const crash = this.crashes.record();
    if (this.lifecycle.isSettling()) {
      this.lifecycle.fail(`exited with code ${code} before it was ready`);
      return;
    }
    if (crash.exhausted) {
      this.lifecycle.fail(
        `crashed ${crash.count} times within ${this.windowMs / 1000}s; giving up`,
      );
      return;
    }
    this.lifecycle.markStarting();
    paneLog(this.id).warn(`exited with code ${code}; restarting in ${crash.delay}ms`);
    this.restartTimer = this.timer.set(() => {
      this.restartTimer = null;
      if (!this.stopping) this.spawn();
    }, crash.delay);
  }

  private async kill(): Promise<void> {
    await killChild(this.proc);
  }

  private requirePeer(): RpcPeer {
    if (this.lifecycle.state === "failed") {
      throw new RpcError(`${this.id} is not running (see diagnostics.log)`);
    }
    if (this.peer === null) throw new RpcError(`${this.id} is restarting`);
    return this.peer;
  }
}
