import type { ConfigService } from "@pane-ade/config";
import type { ConfigPush, PaneViewState, Snapshot } from "@pane-ade/protocol";
import type { PaneAdeServices } from "./services.ts";
import { buildSnapshot, readSurface } from "./snapshot.ts";

type Send = (method: string, params: unknown) => void;

/*
 * What the WS hub needs from the state sequencer: the config payload and the
 * snapshot it pushes when a client opens. The hub never drives projections.
 */
export interface StateSource {
  snapshot(): Promise<Snapshot>;
  config(): ConfigPush;
  views(): Promise<PaneViewState[]>;
}

export class StateSync implements StateSource {
  private revision = 0;
  private tail: Promise<void> = Promise.resolve();

  // @unit server.state-sync Serialize state projections and revisions
  // Runs snapshot and pane/layout projections through one
  // promise queue. Each queued task reads services and sends before the next
  // starts, so messages leave in revision order.
  constructor(
    private readonly services: PaneAdeServices,
    private readonly configService: ConfigService,
    private readonly send: Send,
  ) {}

  // @unit server.state-enqueue Queue one state projection
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task, task);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  // @unit server.state-next-revision Take the next revision
  private nextRevision(): number {
    this.revision += 1;
    return this.revision;
  }

  // @unit server.state-snapshot Build a snapshot for one client
  snapshot(): Promise<Snapshot> {
    return this.enqueue(() => this.projectSnapshot());
  }

  // @unit server.config-payload Build the config payload for one client
  config(): ConfigPush {
    return this.configService.snapshot();
  }

  // @unit server.view-payloads Build the view state of every pane that still exists, for one client
  // Queued behind pending projections, so a pane is already announced when its
  // state arrives. Entries of panes that no longer exist are forgotten here: a write
  // that raced a close would otherwise stay until the server restarts.
  views(): Promise<PaneViewState[]> {
    return this.enqueue(() => this.livingViews());
  }

  // @unit server.view-living Read the pane ids that exist and drop the view state of the rest
  private async livingViews(): Promise<PaneViewState[]> {
    // @call layout.list-all-panes List the panes of every surface
    const known = new Set((await this.services.layout.listAllPanes()).map((pane) => pane.id));
    const living: PaneViewState[] = [];
    // @call layout.view-all List every pane's view state
    for (const { paneId, view, restoredAt } of this.services.views.all()) {
      if (!known.has(paneId)) {
        // @call layout.view-forget Forget the view state of a pane that is gone
        this.services.views.forgetPane(paneId);
        continue;
      }
      living.push({ paneId, view, ...(restoredAt !== undefined ? { restoredAt } : {}) });
    }
    return living;
  }

  // @unit server.sync-view Send one pane's view state in order with the other pushes
  syncView(entry: PaneViewState): Promise<void> {
    return this.enqueue(async () => this.send("state.view", entry));
  }

  // @unit server.sync-config Send a config update
  syncConfig(): void {
    this.send("state.config", this.config());
  }

  // @unit server.state-project-snapshot Project and return a snapshot
  private async projectSnapshot(): Promise<Snapshot> {
    const state = await buildSnapshot(this.services);
    return { rev: this.revision, ...state };
  }

  // @unit server.sync-snapshot Project and send a snapshot
  syncSnapshot(): Promise<void> {
    return this.enqueue(() => this.emitSnapshot());
  }

  // @unit server.state-emit-snapshot Project and broadcast a snapshot
  private async emitSnapshot(): Promise<void> {
    const state = await buildSnapshot(this.services);
    this.send("state.snapshot", { rev: this.revision, ...state });
  }

  // @unit server.sync-surface Project one changed surface and its panes
  syncSurface(surfaceId: string): Promise<void> {
    return this.enqueue(() => this.emitSurfaceState(surfaceId));
  }

  // @unit server.state-emit-surface Emit one surface's panes and tree
  // Reads both inside the queue so the pair describes one
  // consistent state; each message gets its own revision. An unreadable
  // tree still emits, carrying `layoutError`, so a bad row never blocks
  // the pane projection or hides itself from the shell. A surface that is gone (a removed
  // workspace's) is announced as removed.
  private async emitSurfaceState(surfaceId: string): Promise<void> {
    // @call server.read-surface Read the surface, reporting a bad tree
    let read = await readSurface(this.services.surfaces, surfaceId);
    if (!read) {
      this.send("state.surfaceRemoved", { rev: this.nextRevision(), id: surfaceId });
      return;
    }
    if (read.surface.kind === "dock") {
      // @call layout.dock-heal Repair the dock's trees against its panes
      await this.services.dock.heal();
      read = (await readSurface(this.services.surfaces, surfaceId)) ?? read;
    }
    // @call layout.list-panes List the surface's panes
    const panes = await this.services.layout.listPanes(surfaceId);
    // A float's surface goes first: the client files a pane under the workspace unless it already
    // knows the surface is a float.
    if (read.surface.kind === "float") {
      this.send("state.surface", { rev: this.nextRevision(), ...read });
      this.send("state.panes", { rev: this.nextRevision(), surfaceId, panes });
      return;
    }
    this.send("state.panes", { rev: this.nextRevision(), surfaceId, panes });
    this.send("state.surface", { rev: this.nextRevision(), ...read });
    if (read.surface.kind !== "workspace") return;
    // @call layout.service-get-mobile-view Read the workspace's mobile view
    const view = await this.services.layout.getMobileView(surfaceId);
    this.send("state.mobile", { rev: this.nextRevision(), workspaceId: surfaceId, view });
  }
}
