import { afterAll, afterEach, describe, expect, test } from "bun:test";
import type { Pane } from "@pane-ade/core";
import { focusPane } from "./reveal.ts";
import type { ClientRuntime } from "./runtime.ts";
import { createTestRuntime, fakeTrpc } from "./test-support.ts";

const originalDocument = globalThis.document;
if (typeof globalThis.document === "undefined") {
  (globalThis as unknown as { document: { querySelector: () => null } }).document = {
    querySelector: () => null,
  };
}

let runtime: ClientRuntime | null = null;

afterEach(() => {
  runtime?.disposeAll();
  runtime = null;
});

afterAll(() => {
  if (originalDocument === undefined) {
    delete (globalThis as { document?: unknown }).document;
  } else {
    (globalThis as { document: typeof originalDocument }).document = originalDocument;
  }
});

function pane(id: string): Pane {
  return {
    id,
    surfaceId: "w1",
    type: "demo",
    config: {},
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

describe("focusPane", () => {
  test("focuses a pane in the dock and brings its tab forward", () => {
    const trpc = fakeTrpc();
    runtime = createTestRuntime([], { trpc: trpc.client });
    runtime.client.store.setState({
      activeWorkspaceId: "w1",
      panes: [],
      surfacePanes: [
        { ...pane("a"), surfaceId: "dock:right" },
        { ...pane("b"), surfaceId: "dock:right" },
      ],
      surfaces: {
        "dock:right": {
          id: "dock:right",
          kind: "dock",
          side: "right",
          order: 0,
          root: { type: "stack", tabs: [{ pane: "a" }, { pane: "b" }], active: "a" },
        },
      },
    });

    focusPane("b");

    expect(runtime.client.store.getState().focusedPaneId).toBe("b");
    expect(trpc.sent).toEqual([{ path: "pane.activate", input: { paneId: "b" } }]);
  });

  test("in the mobile view, shows a pane in its workspace's shared view without activating anything", () => {
    const trpc = fakeTrpc();
    runtime = createTestRuntime([], { trpc: trpc.client });
    runtime.client.store.setState({
      shellMode: "mobile",
      activeWorkspaceId: "w1",
      panes: [],
      surfaces: { w2: { id: "w2", kind: "workspace", root: null } },
      panesByWorkspace: { w2: [{ ...pane("b"), surfaceId: "w2" }] },
    });

    focusPane("b");

    const state = runtime.client.store.getState();
    expect(state.focusedPaneId).toBe("b");
    expect(state.mobileDevice.workspaceId).toBe("w2");
    expect(trpc.sent).toEqual([
      {
        path: "mobile.update",
        input: { workspaceId: "w2", action: { kind: "show", paneId: "b" } },
      },
    ]);
    expect(trpc.mutations).toEqual([]);
  });

  test("on the desktop, focusing a mobile preview never puts it in the mobile view it shows", () => {
    const trpc = fakeTrpc();
    runtime = createTestRuntime([], { trpc: trpc.client });
    runtime.client.store.setState({
      activeWorkspaceId: "w1",
      panes: [{ ...pane("preview"), type: "mobile-preview" }],
    });

    focusPane("preview");

    expect(trpc.sent.filter((call) => call.path === "mobile.update")).toEqual([]);
  });

  test("does nothing for a pane that no workspace or dock holds", () => {
    const trpc = fakeTrpc();
    runtime = createTestRuntime([], { trpc: trpc.client });

    focusPane("nowhere");

    expect(runtime.client.store.getState().focusedPaneId).toBeNull();
    expect(trpc.sent).toEqual([]);
    expect(trpc.mutations).toEqual([]);
  });
});
