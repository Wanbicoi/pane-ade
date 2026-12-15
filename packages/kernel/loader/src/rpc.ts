/*
 * JSON-RPC 2.0 over newline-delimited text. The peer is transport-agnostic:
 * the caller supplies `write` and feeds incoming lines to `receive`, so the
 * same code runs on both ends of a child process's stdio and in tests.
 */
import { errorMessage } from "@pane-ade/core";

const METHOD_NOT_FOUND = -32601;
const APPLICATION_ERROR = -32000;
export const INVALID_PARAMS = -32602;
/** @public Protocol error code. */
export const MESSAGE_TOO_LARGE = -32001;
export const PROVIDER_UNAVAILABLE = -32010;
export const UNDECLARED_SERVICE = -32011;
/** A pane method failed in a way it expects; the message is written for the caller. */
export const PANE_EXPECTED_FAILURE = -32020;
/** A call was cancelled before it finished. */
/** @public Protocol error code. */
export const REQUEST_CANCELLED = -32800;

/**
 * Default cap on one protocol line. Larger results paginate or use the HTTP data plane.
 * TODO: the 20 MiB cap is a stopgap; move the large replies that need it to pagination or HTTP.
 */
const DEFAULT_MAX_MESSAGE_BYTES = 20 * 1024 * 1024;

export class RpcError extends Error {
  constructor(
    message: string,
    readonly code: number = APPLICATION_ERROR,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = "RpcError";
  }
}

type TimerHandle = number | ReturnType<typeof setTimeout>;

interface RpcTimer {
  set(callback: () => void, ms: number): TimerHandle;
  clear(handle: TimerHandle): void;
}

const REAL_TIMER: RpcTimer = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (handle) => clearTimeout(handle),
};

interface RpcPeerOptions {
  write(line: string): void;
  onRequest?(method: string, params: unknown, signal: AbortSignal): unknown | Promise<unknown>;
  onPush?(method: string, params: unknown): void;
  /**
   * NOTE: Called when `onPush` throws, so one bad push is reported instead of escaping the read loop as
   * an unhandled rejection that takes the process down. Without it the error is rethrown.
   */
  onPushError?(method: string, error: unknown): void;
  onOtherLine?(line: string): void;
  timeoutMs?: number;
  maxMessageBytes?: number;
  timer?: RpcTimer;
}

interface CallOptions {
  /** Aborting sends `$/cancel` and rejects the call with {@link REQUEST_CANCELLED}. */
  signal?: AbortSignal;
}

export interface RpcPeer {
  receive(line: string): void;
  /**
   * NOTE: Call a method and get its raw result. The caller parses it with the schema
   * that owns the shape; the transport cannot know it.
   */
  call(method: string, params?: unknown, options?: CallOptions): Promise<unknown>;
  notify(method: string, params?: unknown): void;
  close(reason: Error): void;
}

interface Pending {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: TimerHandle;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// @unit loader.rpc-peer Create a JSON-RPC peer
// Requests carry an id and get exactly one reply; pushes carry
// none. A handler that throws becomes an error reply, never a crash.
export function createRpcPeer(options: RpcPeerOptions): RpcPeer {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const maxBytes = options.maxMessageBytes ?? DEFAULT_MAX_MESSAGE_BYTES;
  const timer = options.timer ?? REAL_TIMER;
  const pending = new Map<number, Pending>();
  /** Requests this peer is answering, so `$/cancel` can abort their handlers. */
  const serving = new Map<unknown, AbortController>();
  let nextId = 1;

  function send(message: Record<string, unknown>): void {
    const line = JSON.stringify({ jsonrpc: "2.0", ...message });
    const size = Buffer.byteLength(line);
    if (size > maxBytes) {
      throw new RpcError(
        `message of ${size} bytes exceeds the ${maxBytes} byte limit`,
        MESSAGE_TOO_LARGE,
      );
    }
    options.write(line);
  }

  /**
   * NOTE: Send a message that nobody waits on. A write to a peer that already exited
   * is dropped: the exit handler tears the peer down. A message too large to
   * send is a caller bug and still throws.
   */
  function sendQuietly(message: Record<string, unknown>): void {
    try {
      send(message);
    } catch (error) {
      if (error instanceof RpcError) throw error;
    }
  }

  // @unit loader.deliver-push Hand a push to its handler, reporting a throw instead of crashing
  // A handler that throws would escape the read loop as an unhandled rejection and
  // take the process down, so the peer's owner gets the error through `onPushError`.
  function deliverPush(method: string, params: unknown): void {
    try {
      options.onPush?.(method, params);
    } catch (error) {
      if (!options.onPushError) throw error;
      options.onPushError(method, error);
    }
  }

  async function answer(id: unknown, method: string, params: unknown): Promise<void> {
    if (!options.onRequest) {
      sendQuietly({ id, error: { code: METHOD_NOT_FOUND, message: `no handler for ${method}` } });
      return;
    }
    const controller = new AbortController();
    serving.set(id, controller);
    try {
      const result = await options.onRequest(method, params, controller.signal);
      // NOTE: The caller cancelled while the handler ran; a reply now would arrive
      // for a request nobody is waiting on.
      if (controller.signal.aborted) return;
      sendQuietly({ id, result: result === undefined ? null : result });
    } catch (error) {
      if (controller.signal.aborted) return;
      const code = error instanceof RpcError ? error.code : APPLICATION_ERROR;
      const data = error instanceof RpcError ? error.data : undefined;
      // NOTE: An oversized reply must still answer, or the caller waits for its timeout.
      sendQuietly({
        id,
        error: {
          code,
          message: errorMessage(error),
          ...(data === undefined ? {} : { data }),
        },
      });
    } finally {
      serving.delete(id);
    }
  }

  function receive(line: string): void {
    const text = line.trim();
    if (text.length === 0) return;
    let message: unknown;
    try {
      message = JSON.parse(text);
    } catch {
      options.onOtherLine?.(line);
      return;
    }
    // rules: TS-39 exception — the transport only guards the JSON-RPC envelope;
    // `params` and `result` are parsed by the schema that owns each method.
    if (!isRecord(message) || message.jsonrpc !== "2.0") {
      options.onOtherLine?.(line);
      return;
    }
    if (typeof message.method === "string") {
      if (message.id === undefined && message.method === "$/cancel") {
        const target = isRecord(message.params) ? message.params.id : undefined;
        serving.get(target)?.abort();
      } else if (message.id === undefined) {
        deliverPush(message.method, message.params);
      } else void answer(message.id, message.method, message.params);
      return;
    }
    if (typeof message.id !== "number") return;
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    timer.clear(entry.timer);
    if (isRecord(message.error)) {
      const { message: text, code, data } = message.error;
      entry.reject(
        new RpcError(
          typeof text === "string" ? text : "rpc error",
          typeof code === "number" ? code : undefined,
          data,
        ),
      );
    } else {
      entry.resolve(message.result);
    }
  }

  return {
    receive,
    call(method: string, params?: unknown, callOptions: CallOptions = {}): Promise<unknown> {
      const id = nextId++;
      const { signal } = callOptions;
      return new Promise<unknown>((resolve, reject) => {
        if (signal?.aborted) {
          reject(new RpcError(`${method} was cancelled`, REQUEST_CANCELLED));
          return;
        }
        const finish = (): void => {
          const entry = pending.get(id);
          if (!entry) return;
          timer.clear(entry.timer);
          pending.delete(id);
          signal?.removeEventListener("abort", onAbort);
        };
        const onAbort = (): void => {
          finish();
          try {
            send({ method: "$/cancel", params: { id } });
          } catch {}
          reject(new RpcError(`${method} was cancelled`, REQUEST_CANCELLED));
        };
        const handle = timer.set(() => {
          finish();
          reject(new RpcError(`${method} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
        pending.set(id, {
          resolve: (value) => {
            signal?.removeEventListener("abort", onAbort);
            resolve(value);
          },
          reject: (error) => {
            signal?.removeEventListener("abort", onAbort);
            reject(error);
          },
          timer: handle,
        });
        signal?.addEventListener("abort", onAbort, { once: true });
        try {
          send({ id, method, params });
        } catch (error) {
          finish();
          reject(error);
        }
      });
    },
    notify(method: string, params?: unknown): void {
      sendQuietly({ method, params });
    },
    close(reason: Error): void {
      for (const [id, entry] of pending) {
        timer.clear(entry.timer);
        entry.reject(reason);
        pending.delete(id);
      }
    },
  };
}

interface PumpOptions {
  /** Longest line accepted on this stream; a longer one is dropped whole. */
  maxLineBytes?: number;
  /** Called once per dropped line with its byte size, so the owner can log it. */
  onOversize(bytes: number): void;
}

// @unit loader.pump-lines Feed a byte stream to a line handler
// Splits on newlines across chunk boundaries and flushes a trailing
// partial line when the stream ends. A line over the cap is dropped up to its
// newline, so the lines after it still arrive.
export async function pumpLines(
  stream: ReadableStream<Uint8Array>,
  onLine: (line: string) => void,
  options: Readonly<PumpOptions>,
): Promise<void> {
  const maxBytes = options.maxLineBytes ?? DEFAULT_MAX_MESSAGE_BYTES;
  const decoder = new TextDecoder();
  let buffer = "";
  // True while the current line is over the cap: its bytes are counted, not kept.
  let skipping = false;
  let skippedBytes = 0;

  const finish = (piece: string): void => {
    if (skipping) {
      options.onOversize(skippedBytes + Buffer.byteLength(piece));
      skipping = false;
      skippedBytes = 0;
    } else if (Buffer.byteLength(piece) > maxBytes) {
      options.onOversize(Buffer.byteLength(piece));
    } else {
      onLine(piece);
    }
  };

  for await (const chunk of stream) {
    buffer += decoder.decode(chunk, { stream: true });
    let start = 0;
    let index = buffer.indexOf("\n", start);
    while (index >= 0) {
      finish(buffer.slice(start, index));
      start = index + 1;
      index = buffer.indexOf("\n", start);
    }
    buffer = buffer.slice(start);
    if (skipping) {
      skippedBytes += Buffer.byteLength(buffer);
      buffer = "";
    } else if (Buffer.byteLength(buffer) > maxBytes) {
      skipping = true;
      skippedBytes = Buffer.byteLength(buffer);
      buffer = "";
    }
  }
  buffer += decoder.decode();
  if (skipping || buffer.length > 0) finish(buffer);
}
