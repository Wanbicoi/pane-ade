/*
 * Test fixtures for client components.
 *
 * A component reads shell state and the pane registry through the runtime
 * its `<ClientProvider>` carries. Tests build the same runtime the shell does,
 * with a tRPC client that answers in memory, so they drive the real hooks and
 * never reach into the store or a module singleton.
 */
import type { CommandMeta } from "@pane-ade/core";
import type { ClientManifest, CommandHandler } from "@pane-ade/sdk/client";

export { ClientProvider } from "./ClientProvider.tsx";
/** What a pane's view reports as selected, read the way the selection toolbar reads it. */
export { readSelection } from "./selection.ts";

import { createUiClient } from "./client.ts";
import { type ClientRuntime, createClientRuntime } from "./runtime.ts";
import type { TrpcClient, TrpcMutations, TrpcQueries } from "./trpc.ts";
import type { SocketTransport } from "./ws.ts";

export interface TrpcCall {
  readonly path: string;
  readonly input: unknown;
}

export interface FakeTrpcOptions {
  query?(path: string, input: unknown, options?: { signal?: AbortSignal }): unknown;
  mutate?(path: string, input: unknown): unknown;
}

export interface FakeTrpc {
  readonly client: TrpcClient;
  readonly queries: TrpcCall[];
  readonly mutations: TrpcCall[];
  readonly sent: TrpcCall[];
  readonly notified: TrpcCall[];
}

function answer<T>(value: unknown): T {
  return value as T;
}

// @unit ui.fake-trpc Answer a runtime's tRPC calls in memory and record them
// `send` and `notify` are fire-and-forget in the real client, so they
// are recorded and answered without returning a promise a component ignores.
export function fakeTrpc(options: FakeTrpcOptions = {}): FakeTrpc {
  const queries: TrpcCall[] = [];
  const mutations: TrpcCall[] = [];
  const sent: TrpcCall[] = [];
  const notified: TrpcCall[] = [];
  const client: TrpcClient = {
    query(path, input, queryOptions) {
      queries.push({ path, input });
      return Promise.resolve().then(() =>
        answer<TrpcQueries[typeof path]["output"]>(options.query?.(path, input, queryOptions)),
      );
    },
    mutate(path, input) {
      mutations.push({ path, input });
      return Promise.resolve().then(() =>
        answer<TrpcMutations[typeof path]["output"]>(options.mutate?.(path, input)),
      );
    },
    send(path, input) {
      sent.push({ path, input });
      options.mutate?.(path, input);
    },
    notify(path, input) {
      notified.push({ path, input });
      options.mutate?.(path, input);
    },
  };
  return { client, queries, mutations, sent, notified };
}

export interface TestRuntimeOptions {
  trpc?: TrpcClient;
  commands?: Readonly<Record<string, CommandHandler>>;
  commandMeta?: readonly CommandMeta[];
}

// @unit ui.create-test-runtime Compose a client runtime for a component test
// Same composition the shell uses, with no socket and a fake tRPC
// client. `createClientRuntime` also installs the runtime as the active one,
// which `workbench` and non-React pane code read.
export function createTestRuntime(
  manifests: readonly ClientManifest[],
  options: TestRuntimeOptions = {},
): ClientRuntime {
  const client = createUiClient();
  client.trpc = options.trpc ?? fakeTrpc().client;
  return createClientRuntime(manifests, options.commands ?? {}, options.commandMeta ?? [], client);
}

/** A socket transport a test opens, closes and feeds messages to by hand. */
export class FakeTransport implements SocketTransport {
  closed = false;
  private readonly listeners = new Map<string, Array<(event: MessageEvent) => void>>();

  addEventListener(
    type: "open" | "close" | "message",
    listener: (event: MessageEvent) => void,
  ): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.emit("close", new MessageEvent("close"));
  }

  open(): void {
    this.emit("open", new MessageEvent("open"));
  }

  message(data: string): void {
    this.emit("message", new MessageEvent("message", { data }));
  }

  private emit(type: string, event: MessageEvent): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}
