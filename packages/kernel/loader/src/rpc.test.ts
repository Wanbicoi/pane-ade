import { describe, expect, test } from "bun:test";
import { createRpcPeer, MESSAGE_TOO_LARGE, pumpLines, REQUEST_CANCELLED, RpcError } from "./rpc.ts";

function streamOf(...chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

type RpcTimer = NonNullable<NonNullable<Parameters<typeof createRpcPeer>[0]>["timer"]>;

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

function fakeTimer() {
  const callbacks = new Map<number, () => void>();
  let next = 1;
  const timer: RpcTimer = {
    set(callback) {
      const id = next++;
      callbacks.set(id, callback);
      return id;
    },
    clear(handle) {
      callbacks.delete(handle as number);
    },
  };
  return {
    timer,
    tick(): void {
      const [id, callback] = [...callbacks.entries()][0] ?? [];
      if (id === undefined || !callback) throw new Error("no timer to fire");
      callbacks.delete(id);
      callback();
    },
  };
}

function connect() {
  const a: ReturnType<typeof createRpcPeer> = createRpcPeer({
    write: (line) => queueMicrotask(() => b.receive(line)),
    onRequest: (method, params) => {
      if (method === "echo") return params;
      throw new RpcError("nope", -32001);
    },
  });
  const notes: [string, unknown][] = [];
  const b: ReturnType<typeof createRpcPeer> = createRpcPeer({
    write: (line) => queueMicrotask(() => a.receive(line)),
    onPush: (method, params) => notes.push([method, params]),
    timeoutMs: 50,
  });
  return { a, b, notes };
}

describe("rpc peer", () => {
  test("answers a request with its result", async () => {
    const { b } = connect();
    expect(await b.call("echo", { x: 1 })).toEqual({ x: 1 });
  });

  test("turns a thrown handler error into a rejection carrying the code", async () => {
    const { b } = connect();
    const error = await b.call("boom").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RpcError);
    expect((error as RpcError).code).toBe(-32001);
  });

  test("delivers pushes without a reply", async () => {
    const { a, notes } = connect();
    a.notify("ping", { n: 2 });
    await Promise.resolve();
    await Promise.resolve();
    expect(notes).toEqual([["ping", { n: 2 }]]);
  });

  test("times out when the other side never answers", async () => {
    const timers = fakeTimer();
    const silent = createRpcPeer({ write: () => {}, timeoutMs: 20, timer: timers.timer });
    const pending = silent.call("x");
    timers.tick();
    await expect(pending).rejects.toThrow("timed out");
  });

  test("close rejects pending calls", async () => {
    const silent = createRpcPeer({ write: () => {}, timeoutMs: 1000 });
    const pending = silent.call("x");
    silent.close(new Error("gone"));
    expect(pending).rejects.toThrow("gone");
  });

  test("non-protocol lines go to onOtherLine", () => {
    const seen: string[] = [];
    const peer = createRpcPeer({ write: () => {}, onOtherLine: (line) => seen.push(line) });
    peer.receive("hello world");
    peer.receive('{"not":"rpc"}');
    expect(seen).toEqual(["hello world", '{"not":"rpc"}']);
  });
});

describe("rpc peer cancellation, size cap and error data", () => {
  function pair(options: { maxMessageBytes?: number } = {}) {
    let aborted = false;
    const a: ReturnType<typeof createRpcPeer> = createRpcPeer({
      write: (line) => queueMicrotask(() => b.receive(line)),
      onRequest: (method, params, signal) => {
        if (method === "slow") {
          return new Promise((resolve) => {
            signal.addEventListener("abort", () => {
              aborted = true;
              resolve("stopped");
            });
          });
        }
        if (method === "kind") throw new RpcError("bad", -32000, { kind: "PaneAdeError" });
        return params;
      },
      ...options,
    });
    const b: ReturnType<typeof createRpcPeer> = createRpcPeer({
      write: (line) => queueMicrotask(() => a.receive(line)),
      timeoutMs: 200,
    });
    return { a, b, wasAborted: () => aborted };
  }

  test("aborting a call sends $/cancel and aborts the handler", async () => {
    const { b, wasAborted } = pair();
    const controller = new AbortController();
    const call = b.call("slow", null, { signal: controller.signal });
    await Promise.resolve();
    controller.abort();
    const error = await call.catch((e: unknown) => e);
    expect((error as RpcError).code).toBe(REQUEST_CANCELLED);
    expect(wasAborted()).toBe(true);
  });

  test("an already aborted signal rejects without sending", async () => {
    const { b } = pair();
    const controller = new AbortController();
    controller.abort();
    const error = await b.call("echo", 1, { signal: controller.signal }).catch((e: unknown) => e);
    expect((error as RpcError).code).toBe(REQUEST_CANCELLED);
  });

  test("a cancelled request gets no reply frame", async () => {
    const replies: string[] = [];
    const peer = createRpcPeer({
      write: (line) => replies.push(line),
      onRequest: (_method, _params, signal) =>
        new Promise((resolve) => {
          signal.addEventListener("abort", () => resolve("stopped"));
        }),
    });
    peer.receive(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "slow" }));
    await Promise.resolve();
    peer.receive(JSON.stringify({ jsonrpc: "2.0", method: "$/cancel", params: { id: 1 } }));
    await flush();
    expect(replies).toEqual([]);
  });

  test("an oversized request rejects with a typed error instead of being sent", async () => {
    const small = createRpcPeer({ write: () => {}, maxMessageBytes: 100 });
    const error = await small.call("echo", "x".repeat(500)).catch((e: unknown) => e);
    expect((error as RpcError).code).toBe(MESSAGE_TOO_LARGE);
  });

  test("an oversized reply still answers the caller with an error", async () => {
    const { b } = pair({ maxMessageBytes: 200 });
    const error = await b.call("echo", "x".repeat(400)).catch((e: unknown) => e);
    // The request itself is accepted by b (default cap); a's reply exceeds a's cap.
    expect((error as RpcError).code).toBe(MESSAGE_TOO_LARGE);
  });

  test("error data survives the wire", async () => {
    const { b } = pair();
    const error = await b.call("kind").catch((e: unknown) => e);
    expect((error as RpcError).data).toEqual({ kind: "PaneAdeError" });
  });
});

describe("rpc peer with a peer that has gone away", () => {
  const gone = () => {
    throw new Error("EPIPE: broken pipe, write");
  };

  test("a reply to a closed peer is dropped instead of throwing", async () => {
    const unhandled: unknown[] = [];
    const record = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", record);
    try {
      const peer = createRpcPeer({ write: gone, onRequest: () => "ok" });
      peer.receive(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "anything" }));
      await flush();
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", record);
    }
  });

  test("a push to a closed peer is dropped instead of throwing", () => {
    const peer = createRpcPeer({ write: gone });
    expect(() => peer.notify("ping")).not.toThrow();
  });

  test("an oversized push still throws, because that is a caller bug", () => {
    const peer = createRpcPeer({ write: () => {}, maxMessageBytes: 50 });
    expect(() => peer.notify("ping", "x".repeat(200))).toThrow("exceeds");
  });
});

describe("rpc peer with a push handler that throws", () => {
  const push = JSON.stringify({ jsonrpc: "2.0", method: "pane.config", params: {} });

  test("hands the error to onPushError instead of throwing out of receive", () => {
    const reported: [string, string][] = [];
    const peer = createRpcPeer({
      write: () => {},
      onPush: () => {
        throw new Error("bad payload");
      },
      onPushError: (method, error) =>
        reported.push([method, error instanceof Error ? error.message : String(error)]),
    });
    expect(() => peer.receive(push)).not.toThrow();
    expect(reported).toEqual([["pane.config", "bad payload"]]);
  });

  test("still throws when nobody asked to handle the error", () => {
    const peer = createRpcPeer({
      write: () => {},
      onPush: () => {
        throw new Error("bad payload");
      },
    });
    expect(() => peer.receive(push)).toThrow("bad payload");
  });
});

describe("pumpLines", () => {
  test("joins a line split across chunks", async () => {
    const lines: string[] = [];
    await pumpLines(streamOf('{"a"', ":1}\n{", '"b":2}\n'), (line) => lines.push(line), {
      onOversize: () => {
        throw new Error("no line should be dropped");
      },
    });
    expect(lines).toEqual(['{"a":1}', '{"b":2}']);
  });

  test("flushes a trailing partial line when the stream ends", async () => {
    const lines: string[] = [];
    await pumpLines(streamOf("done\ntail"), (line) => lines.push(line), {
      onOversize: () => {
        throw new Error("no line should be dropped");
      },
    });
    expect(lines).toEqual(["done", "tail"]);
  });

  test("drops an oversized line, reports its size, and keeps the next line", async () => {
    const lines: string[] = [];
    const reported: number[] = [];
    await pumpLines(streamOf(`${"x".repeat(300)}\nok\n`), (line) => lines.push(line), {
      maxLineBytes: 100,
      onOversize: (bytes) => reported.push(bytes),
    });
    expect(lines).toEqual(["ok"]);
    expect(reported).toEqual([300]);
  });

  test("drops an oversized line spread over several chunks", async () => {
    const lines: string[] = [];
    const reported: number[] = [];
    await pumpLines(
      streamOf("x".repeat(80), "x".repeat(80), "\nok\n"),
      (line) => lines.push(line),
      {
        maxLineBytes: 100,
        onOversize: (bytes) => reported.push(bytes),
      },
    );
    expect(lines).toEqual(["ok"]);
    expect(reported).toEqual([160]);
  });

  test("accepts a 10 MiB line under the default cap", async () => {
    const lines: string[] = [];
    const reported: number[] = [];
    const big = "x".repeat(10 * 1024 * 1024);
    await pumpLines(streamOf(`${big}\n`), (line) => lines.push(line), {
      onOversize: (bytes) => reported.push(bytes),
    });
    expect(lines).toEqual([big]);
    expect(reported).toEqual([]);
  });
});
