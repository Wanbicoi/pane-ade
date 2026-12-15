import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { CONTRACT_VERSION, emptyPaneDefinition } from "@pane-ade/sdk";
import type { ClientManifest } from "@pane-ade/sdk/client";
import type { ClientRuntime, Pane } from "@pane-ade/ui";
import { createTestRuntime } from "@pane-ade/ui/test-support";
import { startRecording } from "./recorder.ts";
import { useNavigator } from "./state.ts";
import { emptyTrail, type Trail } from "./trail.ts";

const EDITOR: ClientManifest = {
  id: "demo",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: { editor: emptyPaneDefinition("editor") },
  views: { editor: { icon: "puzzle", title: () => "editor", View: () => null } },
};

let runtime: ClientRuntime | null = null;
let stopRecording: (() => void) | null = null;

beforeEach(() => {
  useNavigator.setState({ trail: emptyTrail(), unavailable: {}, settlingUntil: 0 });
});

afterEach(() => {
  stopRecording?.();
  stopRecording = null;
  runtime?.disposeAll();
  runtime = null;
});

function pane(id: string, path: string): Pane {
  return {
    id,
    surfaceId: "w1",
    type: "editor",
    config: { path },
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

function setup(panes: Pane[], focusedPaneId: string | null) {
  runtime = createTestRuntime([EDITOR]);
  runtime.client.store.setState({
    connected: true,
    activeWorkspaceId: "w1",
    panes,
    panesByWorkspace: { w1: panes },
    focusedPaneId,
  });
  return runtime.client.store;
}

function trail(): Trail {
  return useNavigator.getState().trail;
}

const stops = (): number => Object.keys(trail().stops).length;

describe("startRecording", () => {
  test("records the seeded place and then each jump with no delay", () => {
    const store = setup([pane("p1", "/a")], "p1");
    store.getState().setView("p1", { view: { path: "/a", line: 1, col: 1 } });

    stopRecording = startRecording();
    expect(stops()).toBe(1);

    store.getState().setView("p1", { view: { path: "/a", line: 30, col: 1 } });
    expect(stops()).toBe(2);

    store.getState().setView("p1", { view: { path: "/a", line: 60, col: 1 } });
    expect(stops()).toBe(3);
    expect(trail().stops[trail().current ?? ""]?.place.label).toBe("a:60");
  });

  test("a small cursor move in the same file folds into the current stop", () => {
    const store = setup([pane("p1", "/a")], "p1");

    stopRecording = startRecording();
    store.getState().setView("p1", { view: { path: "/a", line: 2, col: 1 } });
    store.getState().setView("p1", { view: { path: "/a", line: 3, col: 9 } });

    expect(stops()).toBe(1);
    expect(trail().stops[trail().current ?? ""]?.place.label).toBe("a:3");
    expect(trail().stops[trail().current ?? ""]?.place.view).toEqual({
      path: "/a",
      line: 3,
      col: 9,
    });
  });

  test("the same place reported again adds nothing", () => {
    const store = setup([pane("p1", "/a")], "p1");
    store.getState().setView("p1", { view: { path: "/a", line: 1, col: 1 } });

    stopRecording = startRecording();
    const seeded = stops();
    store.getState().setView("p1", { view: { path: "/a", line: 1, col: 1 } });

    expect(stops()).toBe(seeded);
  });

  test("records the pane a focus move lands on", () => {
    const store = setup([pane("p1", "/a"), pane("p2", "/b")], "p1");

    stopRecording = startRecording();
    const seeded = stops();
    store.setState({ focusedPaneId: "p2" });

    expect(stops()).toBe(seeded + 1);
    expect(trail().stops[trail().current ?? ""]?.place.label).toBe("b");
  });

  test("a pane with nothing to restore is recorded when focused", () => {
    const store = setup(
      [pane("p1", "/a"), { ...pane("t1", ""), type: "terminal", config: {} }],
      "p1",
    );

    stopRecording = startRecording();
    store.setState({ focusedPaneId: "t1" });

    expect(trail().stops[trail().current ?? ""]?.place.paneId).toBe("t1");
  });

  test("focusing the pane that is already current adds nothing", () => {
    const store = setup([pane("p1", "/a"), pane("p2", "/b")], "p1");

    stopRecording = startRecording();
    const seeded = stops();
    store.setState({ focusedPaneId: "p1" });

    expect(stops()).toBe(seeded);
  });

  test("stops recording once the returned function runs", () => {
    const store = setup([pane("p1", "/a")], "p1");
    stopRecording = startRecording();
    const seeded = stops();
    stopRecording();
    stopRecording = null;

    store.getState().setView("p1", { view: { path: "/a", line: 9, col: 1 } });

    expect(stops()).toBe(seeded);
  });
});

describe("the focused pane closing", () => {
  const closeP2 = { panes: [pane("p1", "/a")], panesByWorkspace: { w1: [pane("p1", "/a")] } };

  function visitP1ThenP2() {
    const store = setup([pane("p1", "/a"), pane("p2", "/b")], "p1");
    stopRecording = startRecording();
    store.setState({ focusedPaneId: "p2" });
    return store;
  }

  test("focuses the previous open pane", () => {
    const store = visitP1ThenP2();

    store.setState(closeP2);

    expect(store.getState().focusedPaneId).toBe("p1");
  });

  test("records the move as a stop below the one at close", () => {
    const store = visitP1ThenP2();
    const atClose = trail().current;

    store.setState(closeP2);

    const current = trail().stops[trail().current ?? ""];
    expect(current?.place.paneId).toBe("p1");
    expect(current?.parentId).toBe(atClose);
  });

  test("a view the pane shown in its place reports at the close does not take focus", () => {
    const panes = [pane("p1", "/a"), pane("p2", "/b"), pane("p3", "/c")];
    const store = setup(panes, "p1");
    stopRecording = startRecording();
    store.setState({ focusedPaneId: "p2" });
    store.setState({ focusedPaneId: "p3" });

    store.setState({
      panes: [pane("p1", "/a"), pane("p2", "/b")],
      panesByWorkspace: { w1: [pane("p1", "/a"), pane("p2", "/b")] },
      views: { p1: { view: { path: "/a", line: 1, col: 1 } } },
    });

    expect(store.getState().focusedPaneId).toBe("p2");
  });

  test("a pane open only in another workspace is not focused on close", () => {
    const p1 = pane("p1", "/a");
    const p2 = pane("p2", "/b");
    const store = setup([p1, p2], "p1");
    stopRecording = startRecording();
    store.setState({ focusedPaneId: "p2" });

    store.setState({
      panes: [],
      panesByWorkspace: { w1: [], w2: [p1] },
    });

    expect(store.getState().activeWorkspaceId).toBe("w1");
    expect(store.getState().focusedPaneId).not.toBe("p1");
  });

  test("a workspace switch is not a close", () => {
    const panes = [pane("p1", "/a"), pane("p2", "/b")];
    const store = setup(panes, "p2");
    stopRecording = startRecording();

    store.setState({ activeWorkspaceId: "w2", panes: [], panesByWorkspace: { w1: panes, w2: [] } });

    expect(store.getState().focusedPaneId).toBe("p2");
  });

  test("the mobile view is left to its own history", () => {
    const store = setup([pane("p1", "/a"), pane("p2", "/b")], "p1");
    stopRecording = startRecording();
    store.setState({ focusedPaneId: "p2", shellMode: "mobile" });

    store.setState(closeP2);

    expect(store.getState().focusedPaneId).toBe("p2");
  });
});
