import {
  createHostServer,
  type Host,
  type HostEvent,
  type HostLink,
  hostCallSchema,
  hostEventSchema,
  hostReplySchema,
} from "@pane-ade/core";
import { z } from "zod";

/*
 * A host over a pair of byte streams, such as the standard input and output of a
 * helper started over SSH. One JSON message per line. The helper speaks first,
 * with its protocol and the id of its build, so a caller can tell a stale helper from a current one; then
 * the caller sends `{id, call}` and gets `{id, reply}`, and the helper sends
 * `{event}` for what its processes do.
 */

/** @public The version of the line protocol, which a helper says in its hello; a connection to a helper that speaks another is refused. */
export const HELPER_PROTOCOL = 6;

const helloSchema = z.object({
  /** The id of the helper's build: a hash of its code, set by `bun run build:host`. */
  id: z.string(),
  protocol: z.number(),
  home: z.string(),
  /**
   * Whether the helper has the user's login environment (what a terminal there has) or
   * only the one it was started with, and why not. A connection says so to whoever owns it.
   */
  environment: z.discriminatedUnion("captured", [
    z.object({ captured: z.literal(true) }),
    z.object({ captured: z.literal(false), reason: z.string() }),
  ]),
  /** Set only when the helper carries a ripgrep and could not unpack it: why, so a search there can say so. */
  ripgrepFailure: z.string().optional(),
});

const callMessageSchema = z.object({ id: z.number(), call: hostCallSchema });

const helperMessageSchema = z.union([
  z.object({ hello: helloSchema }),
  z.object({ id: z.number(), reply: hostReplySchema }),
  z.object({ event: hostEventSchema }),
]);

/** What a helper says about itself when a connection opens. */
export type HelperHello = z.infer<typeof helloSchema>;

export async function* readLines(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let pending = "";
  for await (const chunk of stream) {
    pending += decoder.decode(chunk, { stream: true });
    let end = pending.indexOf("\n");
    while (end !== -1) {
      const line = pending.slice(0, end);
      pending = pending.slice(end + 1);
      if (line.trim() !== "") yield line;
      end = pending.indexOf("\n");
    }
  }
  pending += decoder.decode();
  if (pending.trim() !== "") yield pending;
}

// @unit host.serve-lines Serve a host over a pair of line streams
// Says hello, then answers each call as it arrives, without waiting for the one
// before it, because a command can take a while. When the input ends the caller is
// gone, so every process it started is stopped; so does `stop`, which a helper
// resolves on a signal (a dropped SSH session sends the helper a hangup, and the
// shells it started must not outlive it).
/** @public Run by the helper's own program, which knip does not follow. */
export async function serveHostOverLines(
  host: Host,
  hello: Omit<HelperHello, "protocol" | "home">,
  lines: AsyncIterable<string>,
  send: (line: string) => void,
  options: { stop?: Promise<void> } = {},
): Promise<void> {
  const out = (message: unknown): void => send(JSON.stringify(message));
  const server = createHostServer(host, (event) => out({ event }));
  out({ hello: { ...hello, protocol: HELPER_PROTOCOL, home: host.home } });
  const answering = new Set<Promise<void>>();
  const iterator = lines[Symbol.asyncIterator]();
  const stopped = options.stop?.then(() => "stopped" as const);
  try {
    for (;;) {
      const next = await (stopped ? Promise.race([iterator.next(), stopped]) : iterator.next());
      if (next === "stopped" || next.done) break;
      let message: z.infer<typeof callMessageSchema>;
      try {
        message = callMessageSchema.parse(JSON.parse(next.value));
      } catch {
        // NOTE: Not a call this helper understands; there is no id to answer.
        continue;
      }
      const reply = server
        .call(message.call)
        .then((result) => out({ id: message.id, reply: result }));
      answering.add(reply);
      void reply.finally(() => answering.delete(reply));
    }
  } finally {
    server.dispose();
    await Promise.allSettled([...answering]);
  }
}

/** A connection to a helper: what it said about itself, its link, and when it was lost. */
interface LineConnection {
  hello: Promise<HelperHello>;
  link: HostLink;
  /** Settles when the helper's output ends; every call still waiting then fails. */
  closed: Promise<void>;
}

// @unit host.connect-lines Reach a host served over a pair of line streams
// Calls wait for their reply by id; events go to whoever subscribed. When the
// helper's output ends, calls still waiting fail with the reason instead of
// hanging, because nothing will ever answer them.
export function connectOverLines(
  send: (line: string) => void,
  lines: AsyncIterable<string>,
): LineConnection {
  const pending = new Map<
    number,
    { resolve: (reply: z.infer<typeof hostReplySchema>) => void; reject: (error: Error) => void }
  >();
  const handlers = new Set<(event: HostEvent) => void>();
  const closeHandlers = new Set<(reason: Error) => void>();
  let nextId = 0;
  let resolveHello: (hello: HelperHello) => void = () => undefined;
  let rejectHello: (error: Error) => void = () => undefined;
  const hello = new Promise<HelperHello>((resolve, reject) => {
    resolveHello = resolve;
    rejectHello = reject;
  });
  // NOTE: A connection that is lost before it says hello is reported through `hello`;
  // nobody who never awaits it should see an unhandled rejection.
  hello.catch(() => undefined);
  /** NOTE: Set once the output has ended: a call made after that has nobody to answer it. */
  let lost: Error | null = null;

  const closed = (async () => {
    try {
      for await (const line of lines) {
        let message: z.infer<typeof helperMessageSchema>;
        try {
          message = helperMessageSchema.parse(JSON.parse(line));
        } catch {
          continue;
        }
        if ("hello" in message) resolveHello(message.hello);
        else if ("event" in message) for (const handler of handlers) handler(message.event);
        else {
          pending.get(message.id)?.resolve(message.reply);
          pending.delete(message.id);
        }
      }
    } finally {
      const ended = new Error("the connection to the host closed");
      lost = ended;
      rejectHello(ended);
      for (const waiting of pending.values()) waiting.reject(ended);
      pending.clear();
      for (const handler of [...closeHandlers]) handler(ended);
      closeHandlers.clear();
    }
  })();

  const link: HostLink = {
    call: (call) =>
      new Promise((resolve, reject) => {
        if (lost) {
          reject(lost);
          return;
        }
        const id = ++nextId;
        pending.set(id, { resolve, reject });
        try {
          send(JSON.stringify({ id, call }));
        } catch (error) {
          pending.delete(id);
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      }),
    onEvent: (handler) => {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    onClose: (handler) => {
      if (lost) {
        handler(lost);
        return () => false;
      }
      closeHandlers.add(handler);
      return () => closeHandlers.delete(handler);
    },
  };
  return { hello, link, closed };
}
