import type { CloseSuccessor } from "@pane-ade/sdk/client";
import type { StoreApi } from "zustand";
import { createPushClient, type PushClient } from "./push.ts";
import { type ClientState, createUiStore } from "./store.ts";
import { createTrpcClient, type TrpcClient } from "./trpc.ts";
import { PaneAdeSocket, type SocketTransport } from "./ws.ts";

/*
 * Everything one shell needs to talk to the server. The composition root
 * creates exactly one of these and hands it to `createClientRuntime`; nothing
 * here is constructed at import time.
 */
export interface UiClient {
  store: ClientStore;
  push: PushClient;
  socket: PaneAdeSocket;
  trpc: TrpcClient;
  /** The panes' answers to where focus goes when the focused pane closes; the runtime fills it. */
  closeSuccessors: CloseSuccessor[];
}

export type ClientStore = StoreApi<ClientState>;

export interface UiClientOptions {
  trpcUrl?: string;
  socketUrl?: string;
  createTransport?: (url: string) => SocketTransport;
}

// @unit ui.create-client Create the browser client bundle
// The store, push table, socket and tRPC client belong together: one
// runtime gets one bundle, and a second runtime gets a second bundle with no
// shared handlers. The socket is not connected until the shell mounts.
export function createUiClient(options: UiClientOptions = {}): UiClient {
  const push = createPushClient();
  const socket = new PaneAdeSocket({
    push,
    url: options.socketUrl,
    createTransport: options.createTransport,
  });
  const trpc = createTrpcClient({ url: options.trpcUrl });
  const store = createUiStore();
  return { store, push, socket, trpc, closeSuccessors: [] };
}
