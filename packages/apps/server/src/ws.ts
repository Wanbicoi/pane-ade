import { errorMessage } from "@pane-ade/core";
import { createLogger } from "@pane-ade/core/logger";
import type { PushName, PushParams } from "@pane-ade/protocol";
import type { StateSource } from "./state-sync.ts";

const log = createLogger("server");

interface WsClient {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
}

const WS_OPEN = 1;
const MAX_SEND_FAILURES = 3;

function frame(method: string, params: unknown): string {
  return JSON.stringify(params === undefined ? { method } : { method, params });
}

export class WsHub {
  readonly clients = new Set<WsClient>();
  private readonly failures = new Map<WsClient, number>();
  private state: StateSource | null = null;

  // @unit server.ws-attach-state Attach the ordered state sequencer
  attachState(state: StateSource): void {
    this.state = state;
  }

  // @unit server.ws-open Accept a client and push config then the snapshot
  async open(ws: WsClient): Promise<void> {
    this.clients.add(ws);
    // @call server.ws-send-config Push the config
    this.sendConfig(ws);
    // @call server.ws-send-snapshot Push the snapshot
    await this.sendSnapshot(ws);
    // @call server.ws-send-views Push every pane's view state
    await this.sendViews(ws);
  }

  // @unit server.ws-close Drop a client
  close(ws: WsClient): void {
    this.clients.delete(ws);
    this.failures.delete(ws);
  }

  // @unit server.ws-broadcast Broadcast a kernel push to every client
  broadcast<N extends PushName>(method: N, params: PushParams<N>): void {
    this.send(method, params);
  }

  // @unit server.ws-send Send a pane push to every client
  // Pane pushes are owned by their pane and are not in the
  // closed kernel catalog, so the transport stays generic here.
  send(method: string, params: unknown): void {
    const payload = frame(method, params);
    for (const ws of this.clients) this.deliver(ws, payload);
  }

  // @unit server.ws-deliver Send one frame to one client without letting it break the broadcast
  // A client that keeps failing is removed and closed after three
  // attempts; the others still receive the frame.
  private deliver(ws: WsClient, payload: string): void {
    if (ws.readyState !== WS_OPEN) return;
    try {
      ws.send(payload);
      this.failures.delete(ws);
    } catch (error) {
      const failures = (this.failures.get(ws) ?? 0) + 1;
      if (failures < MAX_SEND_FAILURES) {
        this.failures.set(ws, failures);
        log.warn(`send failed (${failures}/${MAX_SEND_FAILURES}): ${errorMessage(error)}`);
        return;
      }
      this.failures.delete(ws);
      this.clients.delete(ws);
      try {
        ws.close();
      } catch {
        // NOTE: The client is already unusable; there is nothing left to close.
      }
      log.warn(`dropped client after ${failures} send failures: ${errorMessage(error)}`);
    }
  }

  // @unit server.ws-send-config Send the config payload to one client
  private sendConfig(ws: WsClient): void {
    if (!this.state) return;
    this.sendTo(ws, "state.config", this.state.config());
  }

  // @unit server.ws-send-snapshot Send the snapshot to one client
  private async sendSnapshot(ws: WsClient): Promise<void> {
    if (!this.state) return;
    try {
      const snapshot = await this.state.snapshot();
      this.sendTo(ws, "state.snapshot", snapshot);
    } catch (error) {
      log.warn(`snapshot failed: ${errorMessage(error)}`);
    }
  }

  // @unit server.ws-send-views Send every pane's view state to one client
  // After the snapshot, so a state names a pane the client already has.
  private async sendViews(ws: WsClient): Promise<void> {
    if (!this.state) return;
    try {
      for (const entry of await this.state.views()) this.sendTo(ws, "state.view", entry);
    } catch (error) {
      log.warn(`view state failed: ${errorMessage(error)}`);
    }
  }

  private sendTo<N extends PushName>(ws: WsClient, method: N, params: PushParams<N>): void {
    this.deliver(ws, frame(method, params));
  }
}
