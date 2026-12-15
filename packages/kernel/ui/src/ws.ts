import ReconnectingWebSocket from "reconnecting-websocket";
import { reportError } from "./notifications.ts";
import type { PushClient } from "./push.ts";

export interface SocketTransport {
  addEventListener(
    type: "open" | "close" | "message",
    listener: (event: MessageEvent) => void,
  ): void;
  close(): void;
}

interface PaneAdeSocketOptions {
  push: PushClient;
  url?: string;
  createTransport?: (url: string) => SocketTransport;
}

function socketUrl(): string {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${location.host}/ws`;
}

function reconnectingTransport(url: string): SocketTransport {
  return new ReconnectingWebSocket(url, [], {
    minReconnectionDelay: 250,
    maxReconnectionDelay: 5000,
    reconnectionDelayGrowFactor: 2,
  });
}

/*
 * Request/response travels over tRPC HTTP; the socket only receives push
 * frames. One instance belongs to one client runtime. `close()` drops the
 * transport and stops the reconnect loop; a later `connect()` starts a fresh
 * one.
 */
export class PaneAdeSocket {
  private readonly push: PushClient;
  private readonly url: string | null;
  private readonly createTransport: (url: string) => SocketTransport;
  private rws: SocketTransport | null = null;
  private readonly openListeners = new Set<() => void>();
  connected = false;

  constructor(options: PaneAdeSocketOptions) {
    this.push = options.push;
    this.url = options.url ?? null;
    this.createTransport = options.createTransport ?? reconnectingTransport;
  }

  // @unit ui.socket-on-open Call a listener each time the transport opens, including after a reconnect
  /** Returns the function that removes the listener. */
  onOpen(listener: () => void): () => void {
    this.openListeners.add(listener);
    return () => {
      this.openListeners.delete(listener);
    };
  }

  // @unit ui.socket-connect Connect the push-only WebSocket transport
  // The server pushes a snapshot on open, so reconnects need no
  // request. Calling `connect` while a transport is live is a no-op.
  connect(): void {
    if (this.rws) return;
    const rws = this.createTransport(this.url ?? socketUrl());
    this.rws = rws;

    rws.addEventListener("open", () => {
      if (this.rws !== rws) return;
      this.connected = true;
      for (const listener of this.openListeners) {
        try {
          listener();
        } catch (error) {
          reportError(error, { source: "ui.socket-on-open" });
        }
      }
    });
    rws.addEventListener("close", () => {
      // NOTE: An intentional `close()` nulls `rws` first, so a late event from the
      // retired transport cannot touch the next connection's state.
      if (this.rws !== rws) return;
      this.connected = false;
      this.push.reset("connection closed");
    });
    rws.addEventListener("message", (event: MessageEvent) => {
      if (this.rws !== rws) return;
      this.push.receive(String(event.data));
    });
  }

  // @unit ui.socket-close Close the transport and stop reconnecting
  close(): void {
    const rws = this.rws;
    this.rws = null;
    this.connected = false;
    rws?.close();
  }

  // @unit ui.socket-disconnect Stop the socket client
  /** NOTE: Alias kept for call sites that read as "stop the client". */
  disconnect(): void {
    this.close();
  }
}
