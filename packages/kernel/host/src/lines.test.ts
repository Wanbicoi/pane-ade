import { describe, expect, test } from "bun:test";
import { createLocalHost } from "@pane-ade/core/local-host";
import { connectOverLines, HELPER_PROTOCOL, readLines, serveHostOverLines } from "./lines.ts";

const HELLO = JSON.stringify({
  hello: {
    id: "9f9f9f9f",
    protocol: HELPER_PROTOCOL,
    home: "/home/far",
    environment: { captured: true },
  },
});

function streamOf(...chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

async function collect(lines: AsyncIterable<string>): Promise<string[]> {
  const all: string[] = [];
  for await (const line of lines) all.push(line);
  return all;
}

describe("readLines", () => {
  test("splits lines, drops blank ones and keeps a last line with no newline", async () => {
    expect(await collect(readLines(streamOf("a\nb\n\nc")))).toEqual(["a", "b", "c"]);
  });

  test("joins a line cut across chunks, even in the middle of a character", async () => {
    const bytes = new TextEncoder().encode("héllo\nwörld\n");
    const cut = bytes.indexOf(0xc3) + 1;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, cut));
        controller.enqueue(bytes.slice(cut));
        controller.close();
      },
    });
    expect(await collect(readLines(stream))).toEqual(["héllo", "wörld"]);
  });
});

describe("a connection that is lost", () => {
  test("a call waiting when the output ends fails instead of hanging", async () => {
    let end: () => void = () => undefined;
    const ended = new Promise<void>((resolve) => {
      end = resolve;
    });
    const lines = (async function* () {
      yield HELLO;
      await ended;
    })();
    const { link, hello, closed } = connectOverLines(() => undefined, lines);
    await hello;
    const waiting = link.call({ op: "home" });
    end();
    await closed;
    await expect(waiting).rejects.toThrow("the connection to the host closed");
  });

  test("a call made after the connection was lost fails at once", async () => {
    const lines = (async function* () {
      yield HELLO;
    })();
    const { link, closed } = connectOverLines(() => undefined, lines);
    await closed;
    await expect(link.call({ op: "home" })).rejects.toThrow("the connection to the host closed");
  });

  test("tells whoever asked, once and with the reason, when the connection is lost", async () => {
    const lines = (async function* () {
      yield HELLO;
    })();
    const { link, closed } = connectOverLines(() => undefined, lines);
    const reasons: string[] = [];
    link.onClose?.((reason) => reasons.push(reason.message));
    await closed;
    expect(reasons).toEqual(["the connection to the host closed"]);
  });

  test("a handler added after the loss hears it at once", async () => {
    const lines = (async function* () {
      yield HELLO;
    })();
    const { link, closed } = connectOverLines(() => undefined, lines);
    await closed;
    const reasons: string[] = [];
    link.onClose?.((reason) => reasons.push(reason.message));
    expect(reasons).toEqual(["the connection to the host closed"]);
  });

  test("a connection that ends before it says hello rejects the hello", async () => {
    const lines = (async function* () {})();
    const { hello } = connectOverLines(() => undefined, lines);
    await expect(hello).rejects.toThrow("the connection to the host closed");
  });

  test("lines that are not messages are ignored", async () => {
    const lines = (async function* () {
      yield "not json";
      yield JSON.stringify({ unrelated: true });
      yield HELLO;
    })();
    const { hello } = connectOverLines(() => undefined, lines);
    expect((await hello).id).toBe("9f9f9f9f");
  });
});

describe("serving over lines", () => {
  test("answers a call by id and ignores a line that is not a call", async () => {
    const sent: string[] = [];
    const lines = (async function* () {
      yield "garbage";
      yield JSON.stringify({ id: 7, call: { op: "home" } });
    })();
    await serveHostOverLines(
      createLocalHost(),
      { id: "1a1a1a1a", environment: { captured: true } },
      lines,
      (line) => sent.push(line),
    );
    const messages = sent.map((line) => JSON.parse(line));
    expect(messages[0]).toMatchObject({ hello: { id: "1a1a1a1a", protocol: HELPER_PROTOCOL } });
    expect(messages[1]).toEqual({ id: 7, reply: { ok: true, value: createLocalHost().home } });
    expect(messages).toHaveLength(2);
  });

  test("stops when told to, even while it is waiting for input", async () => {
    const lines = (async function* () {
      await new Promise(() => undefined);
      yield "never";
    })();
    let stop: () => void = () => undefined;
    const stopped = new Promise<void>((resolve) => {
      stop = resolve;
    });
    const serving = serveHostOverLines(
      createLocalHost(),
      { id: "1a1a1a1a", environment: { captured: true } },
      lines,
      () => undefined,
      {
        stop: stopped,
      },
    );
    stop();
    await serving;
  });
});
