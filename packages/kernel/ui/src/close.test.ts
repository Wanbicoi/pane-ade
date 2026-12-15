import { beforeEach, describe, expect, mock, test } from "bun:test";
import { CONTRACT_VERSION } from "@pane-ade/sdk";
import type { ClientManifest, CloseSuccessor } from "@pane-ade/sdk/client";

const sent: Array<{ path: string; input: unknown }> = [];
mock.module("./trpc.ts", () => ({
  trpcSend: (path: string, input: unknown) => sent.push({ path, input }),
  trpcMutate: async () => undefined,
  createTrpcClient: () => ({
    query: async () => undefined,
    mutate: async () => undefined,
    send: () => undefined,
    notify: () => undefined,
  }),
}));

const { closePanes } = await import("./close.ts");
const { createClientRuntime } = await import("./runtime.ts");

function manifest(id: string, closeSuccessor: CloseSuccessor): ClientManifest {
  return { id, version: "0.1.0", contract: CONTRACT_VERSION, closeSuccessor };
}

function runtimeWith(...successors: CloseSuccessor[]) {
  const runtime = createClientRuntime(
    successors.map((successor, index) => manifest(`p${index}`, successor)),
  );
  return runtime.client.store;
}

beforeEach(() => {
  sent.length = 0;
});

describe("closing panes", () => {
  test("names the pane that takes the focused pane's place, and focuses it", () => {
    const store = runtimeWith(() => "b");
    store.setState({ focusedPaneId: "a" });
    closePanes(["a"]);
    expect(sent).toEqual([{ path: "pane.close", input: { paneId: "a", activate: "b" } }]);
    expect(store.getState().focusedPaneId).toBe("b");
  });

  test("asks with every pane that is closing and sends the same name for each", () => {
    const asked: Array<readonly string[]> = [];
    const store = runtimeWith((closing) => {
      asked.push(closing);
      return "z";
    });
    store.setState({ focusedPaneId: "b" });
    closePanes(["a", "b"]);
    expect(asked).toEqual([["a", "b"]]);
    expect(sent.map((entry) => entry.input)).toEqual([
      { paneId: "a", activate: "z" },
      { paneId: "b", activate: "z" },
    ]);
  });

  test("names nothing when the focused pane stays open", () => {
    const store = runtimeWith(() => "b");
    store.setState({ focusedPaneId: "c" });
    closePanes(["a"]);
    expect(sent).toEqual([{ path: "pane.close", input: { paneId: "a" } }]);
    expect(store.getState().focusedPaneId).toBe("c");
  });

  test("names nothing in the mobile view, whose history lands the phone", () => {
    const store = runtimeWith(() => "b");
    store.setState({ focusedPaneId: "a", shellMode: "mobile" });
    closePanes(["a"]);
    expect(sent).toEqual([{ path: "pane.close", input: { paneId: "a" } }]);
  });

  test("takes the first pane that names a pane that is not closing", () => {
    const store = runtimeWith(
      () => undefined,
      () => "a",
      () => "c",
      () => "d",
    );
    store.setState({ focusedPaneId: "a" });
    closePanes(["a"]);
    expect(sent).toEqual([{ path: "pane.close", input: { paneId: "a", activate: "c" } }]);
  });

  test("leaves the focus alone when no pane names one", () => {
    const store = runtimeWith(() => undefined);
    store.setState({ focusedPaneId: "a" });
    closePanes(["a"]);
    expect(sent).toEqual([{ path: "pane.close", input: { paneId: "a" } }]);
    expect(store.getState().focusedPaneId).toBe("a");
  });
});
