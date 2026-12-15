import { describe, expect, test } from "bun:test";
import { type CommandMeta, emptyPaneDefinition } from "@pane-ade/core";
import { CONTRACT_VERSION } from "@pane-ade/sdk";
import type { ClientManifest, Opener } from "@pane-ade/sdk/client";
import { createClientRuntime, getRuntime } from "./runtime.ts";

describe("client runtime pushes", () => {
  const objectParser = {
    safeParse(raw: unknown): { success: true; data: Record<string, unknown> } | { success: false } {
      return typeof raw === "object" && raw !== null
        ? { success: true, data: raw as Record<string, unknown> }
        : { success: false };
    },
  };

  test("delivers only the pushes a pane subscribed to", () => {
    const seen: unknown[] = [];
    createClientRuntime([
      {
        id: "test",
        version: "0.1.0",
        contract: CONTRACT_VERSION,
        activate(ctx) {
          ctx.onPush("test.changed", objectParser, (params) => seen.push(params));
        },
      },
    ]);

    getRuntime().notifyPush("test.changed", { value: 1 });
    getRuntime().notifyPush("other.changed", { value: 2 });

    expect(seen).toEqual([{ value: 1 }]);
  });

  test("two runtimes do not share push handlers", () => {
    const seenA: unknown[] = [];
    const seenB: unknown[] = [];
    const manifest = (id: string, seen: unknown[]): ClientManifest => ({
      id,
      version: "0.1.0",
      contract: CONTRACT_VERSION,
      activate(ctx) {
        ctx.onPush("test.changed", objectParser, (params) => seen.push(params));
      },
    });

    const a = createClientRuntime([manifest("a", seenA)]);
    const b = createClientRuntime([manifest("b", seenB)]);
    // The shell bridges each runtime's socket pushes into that runtime.
    a.client.push.onAny((method, params) => a.notifyPush(method, params));
    b.client.push.onAny((method, params) => b.notifyPush(method, params));

    a.client.push.receive(JSON.stringify({ method: "test.changed", params: { value: 1 } }));
    expect(seenA).toEqual([{ value: 1 }]);
    expect(seenB).toEqual([]);

    b.notifyPush("test.changed", { value: 2 });
    expect(seenB).toEqual([{ value: 2 }]);
    expect(seenA).toEqual([{ value: 1 }]);
  });
});

describe("client runtime openers", () => {
  const opener = (id: string): Opener => ({
    kinds: ["file"],
    open: () => ({ type: id, config: {} }),
  });

  test("lists registered openers latest first, so a later pane wins a tie", () => {
    const first = opener("first");
    const second = opener("second");
    createClientRuntime([
      {
        id: "test",
        version: "0.1.0",
        contract: CONTRACT_VERSION,
        activate(ctx) {
          ctx.registerOpener(first);
          ctx.registerOpener(second);
        },
      },
    ]);
    expect(getRuntime().openers).toEqual([second, first]);
  });

  test("forgets openers when the runtime is disposed", () => {
    createClientRuntime([
      {
        id: "test",
        version: "0.1.0",
        contract: CONTRACT_VERSION,
        activate(ctx) {
          ctx.registerOpener(opener("only"));
        },
      },
    ]);
    const runtime = getRuntime();
    runtime.disposeAll();
    expect(runtime.openers).toEqual([]);
  });
});

const DEMO_VIEW = { icon: "puzzle", title: () => "demo", View: () => null };

describe("client runtime pane traits", () => {
  test("exposes the traits a pane definition declares next to its view", () => {
    createClientRuntime([
      {
        id: "traits",
        version: "0.1.0",
        contract: CONTRACT_VERSION,
        panes: {
          ruler: emptyPaneDefinition("ruler", { traits: { headerless: true, fixedSize: "fit" } }),
          plain: emptyPaneDefinition("plain"),
        },
        views: { ruler: DEMO_VIEW, plain: DEMO_VIEW },
      },
    ]);
    expect(getRuntime().panes.ruler?.traits).toEqual({ headerless: true, fixedSize: "fit" });
    expect(getRuntime().panes.plain?.traits).toBeUndefined();
  });
});

const Widget = () => null;

describe("client runtime bar widgets", () => {
  test("keys each widget by its pane package id", () => {
    const runtime = createClientRuntime([
      {
        id: "notes",
        version: "0.1.0",
        contract: CONTRACT_VERSION,
        barWidgets: { clock: { side: "center", Widget } },
      },
    ]);

    expect(runtime.barWidgets).toEqual({ "notes.clock": { side: "center", Widget } });
  });
});

describe("client runtime disposal", () => {
  test("runs every disposer and reports failures after the loop", () => {
    const ran: string[] = [];
    const runtime = createClientRuntime([
      {
        id: "a",
        version: "0.1.0",
        contract: CONTRACT_VERSION,
        activate(ctx) {
          ctx.onDispose(() => ran.push("first"));
          ctx.onDispose(() => {
            ran.push("throw");
            throw new Error("disposer");
          });
        },
        dispose() {
          ran.push("pane-a");
        },
      },
      {
        id: "b",
        version: "0.1.0",
        contract: CONTRACT_VERSION,
        dispose() {
          ran.push("pane-b");
          throw new Error("pane");
        },
      },
    ]);

    expect(() => runtime.disposeAll()).toThrow(AggregateError);
    expect(ran).toEqual(["pane-a", "pane-b", "throw", "first"]);
  });
});

describe("client runtime search providers", () => {
  const provider = (kind: string) => ({ kind, search: () => [] });
  const pane = (id: string, kinds: string[]) => ({
    id,
    version: "0.1.0",
    contract: CONTRACT_VERSION,
    searchProviders: kinds.map(provider),
  });

  test("two panes providing one kind fail, naming both", () => {
    expect(() => createClientRuntime([pane("one", ["text"]), pane("two", ["text"])])).toThrow(
      'search kind "text" is provided by both "one" and "two"',
    );
  });

  test("a pane providing one kind twice fails too", () => {
    expect(() => createClientRuntime([pane("one", ["text", "text"])])).toThrow(
      'search kind "text" is provided by both "one" and "one"',
    );
  });

  test("distinct kinds register in order", () => {
    createClientRuntime([pane("one", ["a"]), pane("two", ["b"])]);
    expect(getRuntime().searchProviders.map((entry) => entry.kind)).toEqual(["a", "b"]);
  });
});

describe("client runtime pane title", () => {
  test("a pane's own name wins over its type's title", () => {
    createClientRuntime([
      {
        id: "titles",
        version: "0.1.0",
        contract: CONTRACT_VERSION,
        panes: { plain: emptyPaneDefinition("plain") },
        views: { plain: DEMO_VIEW },
      },
    ]);
    const pane = { type: "plain" } as Parameters<ReturnType<typeof getRuntime>["paneTitle"]>[0];
    expect(getRuntime().paneTitle(pane)).toBe("demo");
    expect(getRuntime().paneTitle({ ...pane, title: "mine" })).toBe("mine");
  });
});

describe("client runtime declarations", () => {
  const pane = (id: string, extra: Partial<ClientManifest> = {}): ClientManifest => ({
    id,
    version: "0.1.0",
    contract: CONTRACT_VERSION,
    ...extra,
  });

  test("two panes declaring one pane type fail, naming the type", () => {
    expect(() =>
      createClientRuntime([
        pane("one", { panes: { a: emptyPaneDefinition("shared") } }),
        pane("two", { panes: { b: emptyPaneDefinition("shared") } }),
      ]),
    ).toThrow("duplicate pane definition: shared");
  });

  test("two panes declaring one command fail, naming both", () => {
    const command: CommandMeta = { id: "x.run", title: "Run", group: "Test" };
    expect(() =>
      createClientRuntime([
        pane("one", { commands: [command] }),
        pane("two", { commands: [command] }),
      ]),
    ).toThrow('command "x.run" is declared by both "one" and "two"');
  });

  test("a view for a pane type another package owns fails, naming the owner", () => {
    expect(() =>
      createClientRuntime([
        pane("one", { panes: { a: emptyPaneDefinition("alpha") } }),
        pane("two", { views: { alpha: DEMO_VIEW } }),
      ]),
    ).toThrow('pane "two" has a view for pane type "alpha" owned by "one"');
  });

  test("a handler for an undeclared command fails", () => {
    expect(() =>
      createClientRuntime([pane("one", { commandHandlers: { "nope.cmd": () => undefined } })]),
    ).toThrow('pane "one" handles unknown command "nope.cmd"');
  });
});
