import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import type { Pane } from "@pane-ade/core";
import type { ClientRuntime } from "./runtime.ts";
import { createTestRuntime, fakeTrpc } from "./test-support.ts";
import { receivePaneView, setPaneView } from "./view.ts";

let runtime: ClientRuntime | null = null;

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
  runtime?.disposeAll();
  runtime = null;
});

function setup() {
  const trpc = fakeTrpc();
  runtime = createTestRuntime([], { trpc: trpc.client });
  return { trpc, client: runtime.client, state: () => runtime?.client.store.getState() };
}

function pane(id: string): Pane {
  return {
    id,
    surfaceId: "w1",
    type: "editor",
    config: {},
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

const REST = 450;

describe("setPaneView", () => {
  test("the store takes the value at once and one send follows a sweep", () => {
    const { trpc, state } = setup();

    setPaneView("p1", { line: 1 });
    setPaneView("p1", { line: 2 });
    setPaneView("p1", { line: 3 });

    expect(state()?.views.p1).toEqual({ view: { line: 3 } });
    expect(trpc.sent).toEqual([]);
    jest.advanceTimersByTime(REST);
    expect(trpc.sent).toEqual([
      { path: "pane.setView", input: { paneId: "p1", view: { line: 3 } } },
    ]);
  });

  test("reporting the position already held keeps a restore's stamp and sends nothing", () => {
    const { trpc, state } = setup();
    setPaneView("p1", { line: 9 }, { restoredAt: 5 });
    trpc.sent.length = 0;

    setPaneView("p1", { line: 9 });

    expect(state()?.views.p1).toEqual({ view: { line: 9 }, restoredAt: 5 });
    jest.advanceTimersByTime(REST);
    expect(trpc.sent).toEqual([]);
  });

  test("a restore is sent at once with its time", () => {
    const { trpc, state } = setup();

    setPaneView("p1", { line: 9 }, { restoredAt: 5 });

    expect(state()?.views.p1).toEqual({ view: { line: 9 }, restoredAt: 5 });
    expect(trpc.sent).toEqual([
      { path: "pane.setView", input: { paneId: "p1", view: { line: 9 }, restoredAt: 5 } },
    ]);
  });
});

describe("receivePaneView", () => {
  test("takes another client's position", () => {
    const { client, state } = setup();

    receivePaneView(client, { paneId: "p1", view: { line: 4 }, restoredAt: 2 });

    expect(state()?.views.p1).toEqual({ view: { line: 4 }, restoredAt: 2 });
  });

  test("keeps a local write that has not been sent over an older push", () => {
    const { client, state } = setup();

    setPaneView("p1", { line: 8 });
    receivePaneView(client, { paneId: "p1", view: { line: 1 } });
    expect(state()?.views.p1).toEqual({ view: { line: 8 } });

    jest.advanceTimersByTime(REST);
    receivePaneView(client, { paneId: "p1", view: { line: 8 }, restoredAt: 3 });
    expect(state()?.views.p1).toEqual({ view: { line: 8 }, restoredAt: 3 });
  });
});

describe("view state and the pane lists", () => {
  test("a pane that leaves its workspace's list loses its view state, other workspaces keep theirs", () => {
    const { client, state } = setup();
    const store = client.store.getState();
    store.applyPanes("w1", [pane("a"), pane("b")], 1);
    store.applyPanes("w2", [pane("c")], 2);
    store.setView("a", { view: 1 });
    store.setView("b", { view: 2 });
    store.setView("c", { view: 3 });
    store.setView("never-listed", { view: 4 });

    client.store.getState().applyPanes("w1", [pane("b")], 3);

    expect(Object.keys(state()?.views ?? {}).sort()).toEqual(["b", "c", "never-listed"]);
  });

  test("a pane that leaves the dock loses its view state", () => {
    const { client, state } = setup();
    client.store.setState({
      surfaces: {
        "dock:left": { id: "dock:left", kind: "dock", side: "left", order: 0, root: null },
      },
    });
    const store = client.store.getState();
    store.applyPanes("dock:left", [{ ...pane("d"), surfaceId: "dock:left" }], 1);
    store.setView("d", { view: 1 });

    client.store.getState().applyPanes("dock:left", [], 2);

    expect(state()?.views).toEqual({});
  });
});
