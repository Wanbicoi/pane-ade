import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { CONTRACT_VERSION, emptyPaneDefinition } from "@pane-ade/sdk";
import type { ClientManifest } from "@pane-ade/sdk/client";
import type { ClientRuntime, Pane } from "@pane-ade/ui";
import { createTestRuntime, fakeTrpc } from "@pane-ade/ui/test-support";
import type { Place } from "../shared/index.ts";
import { useNavigator } from "./state.ts";
import { emptyTrail } from "./trail.ts";

// NOTE: Opening a pane scrolls it into view; the test DOM has nothing to scroll.
const originalDocument = globalThis.document;

const EDITOR: ClientManifest = {
  id: "demo",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: { editor: emptyPaneDefinition("editor") },
  views: { editor: { icon: "puzzle", title: () => "editor", View: () => null } },
};

let runtime: ClientRuntime | null = null;

const NOW = 1_700_000_000_000;

beforeEach(() => {
  setSystemTime(new Date(NOW));
  useNavigator.setState({ trail: emptyTrail(), unavailable: {}, settlingUntil: 0 });
});

afterEach(() => {
  setSystemTime();
  runtime?.disposeAll();
  runtime = null;
  if (originalDocument === undefined) delete (globalThis as { document?: unknown }).document;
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

function place(paneId: string, path: string, line: number): Place {
  return {
    paneType: "editor",
    paneId,
    workspaceId: "w1",
    config: { path },
    view: { path, line, col: 1 },
    label: `${path}:${line}`,
  };
}

function setup(panes: Pane[], created?: Pane) {
  const trpc = fakeTrpc({ mutate: (path) => (path === "pane.create" ? created : undefined) });
  runtime = createTestRuntime([EDITOR], { trpc: trpc.client });
  runtime.client.store.setState({
    connected: true,
    activeWorkspaceId: "w1",
    panes,
    panesByWorkspace: { w1: panes },
    focusedPaneId: panes[0]?.id ?? null,
  });
  return { trpc, store: runtime.client.store };
}

/**
 * NOTE: Walk to /a:1 then /b:90 in one pane, ten seconds apart. The times are well ahead of the
 * clock so a settling window from an earlier restore never swallows the visit.
 */
function visitTwoFiles(): { first: string; second: string } {
  const start = NOW + 1_000_000;
  useNavigator.getState().observe(place("p1", "/a", 1), start);
  useNavigator.getState().observe(place("p1", "/b", 90), start + 10_000);
  const { trail } = useNavigator.getState();
  const stops = Object.values(trail.stops);
  return {
    first: stops.find((stop) => stop.parentId === null)?.id ?? "",
    second: trail.current ?? "",
  };
}

describe("going back", () => {
  test("points the pane at the earlier file, writes its view with a restore stamp and focuses it", async () => {
    const { trpc, store } = setup([pane("p1", "/b"), pane("p2", "/other")]);
    store.setState({ focusedPaneId: "p2" });
    const { first } = visitTwoFiles();

    await useNavigator.getState().back();

    expect(useNavigator.getState().trail.current).toBe(first);
    expect(trpc.sent.filter((call) => call.path === "pane.update")).toEqual([
      { path: "pane.update", input: { paneId: "p1", config: { path: "/a" } } },
    ]);
    expect(store.getState().views.p1?.view).toEqual({ path: "/a", line: 1, col: 1 });
    expect(store.getState().views.p1?.restoredAt).toBeGreaterThan(0);
    expect(store.getState().focusedPaneId).toBe("p1");
  });

  test("a stop that holds no view still stamps the pane, so it flashes like any restore", async () => {
    const { store } = setup([pane("p1", "/b")]);
    const start = NOW + 1_000_000;
    useNavigator.getState().observe({ ...place("p1", "/a", 1), view: null }, start);
    useNavigator.getState().observe(place("p1", "/b", 90), start + 10_000);
    const root = Object.values(useNavigator.getState().trail.stops).find(
      (stop) => stop.parentId === null,
    );

    await useNavigator.getState().goTo(root?.id ?? "");

    expect(store.getState().views.p1?.restoredAt).toBeGreaterThan(0);
  });

  test("does nothing at the first place, and forward returns to where it was", async () => {
    setup([pane("p1", "/b")]);
    const { first, second } = visitTwoFiles();
    await useNavigator.getState().goTo(first);

    await useNavigator.getState().back();
    expect(useNavigator.getState().trail.current).toBe(first);

    await useNavigator.getState().forward();
    expect(useNavigator.getState().trail.current).toBe(second);
  });

  test("another pane's place is recorded at once while the restored one settles", async () => {
    setup([pane("p1", "/b"), pane("p2", "/other")]);
    const { first } = visitTwoFiles();
    await useNavigator.getState().goTo(first);
    const before = Object.keys(useNavigator.getState().trail.stops).length;

    useNavigator.getState().observe(place("p2", "/other", 1), NOW);

    expect(Object.keys(useNavigator.getState().trail.stops)).toHaveLength(before + 1);
  });

  test("a pane that settles onto the restored place does not add a stop", async () => {
    setup([pane("p1", "/b")]);
    const { first } = visitTwoFiles();
    await useNavigator.getState().goTo(first);
    const stops = Object.keys(useNavigator.getState().trail.stops).length;

    useNavigator.getState().observe(place("p1", "/a", 2), NOW);

    expect(Object.keys(useNavigator.getState().trail.stops)).toHaveLength(stops);
    expect(useNavigator.getState().trail.current).toBe(first);
  });
});

describe("the configured limit", () => {
  test("records at most navigator.maxStops stops", () => {
    const { store } = setup([pane("p1", "/a")]);
    store.getState().applyConfig({
      keymap: { leader: "space", timeoutMs: 1000, bindings: {} },
      sections: { navigator: { maxStops: 10 } },
      customCss: false,
    });
    const start = NOW + 1_000_000;

    for (let index = 0; index < 15; index += 1) {
      useNavigator.getState().observe(place("p1", `/f${index}`, 1), start + index * 10_000);
    }

    expect(Object.keys(useNavigator.getState().trail.stops)).toHaveLength(10);
  });

  test("cuts a stored trail that holds more when it is read", async () => {
    const stored = Array.from({ length: 15 }, (_, index) => ({
      id: `s${index}`,
      parentId: index === 0 ? null : `s${index - 1}`,
      place: place("p1", `/f${index}`, 1),
      at: NOW + index * 1_000,
      visitedChild: null,
      anchor: null,
    }));
    const trpc = fakeTrpc({
      query: (path) => (path === "navigator.load" ? { stops: stored, current: "s14" } : undefined),
    });
    runtime = createTestRuntime([EDITOR], { trpc: trpc.client });
    runtime.client.store.getState().applyConfig({
      keymap: { leader: "space", timeoutMs: 1000, bindings: {} },
      sections: { navigator: { maxStops: 10 } },
      customCss: false,
    });

    await useNavigator.getState().hydrate();

    expect(Object.keys(useNavigator.getState().trail.stops)).toHaveLength(10);
    expect(useNavigator.getState().trail.current).toBe("s14");
  });

  test("keeps a stored trail until the config arrives, then trims on the next record", async () => {
    const stored = Array.from({ length: 15 }, (_, index) => ({
      id: `s${index}`,
      parentId: index === 0 ? null : `s${index - 1}`,
      place: place("p1", `/f${index}`, 1),
      at: NOW + index * 1_000,
      visitedChild: null,
      anchor: null,
    }));
    const trpc = fakeTrpc({
      query: (path) => (path === "navigator.load" ? { stops: stored, current: "s14" } : undefined),
    });
    runtime = createTestRuntime([EDITOR], { trpc: trpc.client });

    await useNavigator.getState().hydrate();
    expect(Object.keys(useNavigator.getState().trail.stops)).toHaveLength(15);
    expect(trpc.sent).toEqual([]);

    runtime.client.store.getState().applyConfig({
      keymap: { leader: "space", timeoutMs: 1000, bindings: {} },
      sections: { navigator: { maxStops: 10 } },
      customCss: false,
    });
    useNavigator.getState().observe(place("p1", "/new", 1), NOW + 1_000_000);

    expect(Object.keys(useNavigator.getState().trail.stops)).toHaveLength(10);
  });
});

describe("a stop whose pane is gone", () => {
  test("is opened again in a new pane, which the stop keeps", async () => {
    const { store } = setup([pane("p9", "/x")], pane("p3", "/a"));
    const { first } = visitTwoFiles();
    store.setState({ panes: [], panesByWorkspace: { w1: [] }, focusedPaneId: null });

    await useNavigator.getState().goTo(first);

    expect(useNavigator.getState().trail.stops[first]?.place.paneId).toBe("p3");
    expect(useNavigator.getState().unavailable[first]).toBeUndefined();
  });

  test("is marked unavailable when nothing could be opened", async () => {
    const { store } = setup([pane("p9", "/x")]);
    const { first } = visitTwoFiles();
    store.setState({ panes: [], panesByWorkspace: { w1: [] }, focusedPaneId: null });

    await useNavigator.getState().goTo(first);

    expect(useNavigator.getState().unavailable[first]).toBe(true);
    expect(useNavigator.getState().trail.current).toBe(first);
  });
});

describe("the focused pane closing", () => {
  function visitTwoPanes(): void {
    const start = NOW + 1_000_000;
    useNavigator.getState().observe(place("p1", "/a", 1), start);
    useNavigator.getState().observe(place("p2", "/b", 1), start + 10_000);
  }

  test("focuses the pane of the nearest earlier stop that is still open", () => {
    const { store } = setup([pane("p1", "/a"), pane("p2", "/b")]);
    visitTwoPanes();
    store.setState({ panes: [pane("p1", "/a")], panesByWorkspace: { w1: [pane("p1", "/a")] } });

    useNavigator.getState().focusedPaneClosed();

    expect(store.getState().focusedPaneId).toBe("p1");
  });

  test("skips a stop whose pane is in another workspace, so the close never switches", () => {
    const { trpc, store } = setup([pane("p1", "/a"), pane("p2", "/b")]);
    visitTwoPanes();
    store.setState({
      activeWorkspaceId: "w2",
      panes: [],
      panesByWorkspace: { w1: [pane("p1", "/a")], w2: [] },
      focusedPaneId: "p2",
    });

    expect(useNavigator.getState().focusedPaneClosed()).toBe(false);
    expect(trpc.mutations).toEqual([]);
    expect(store.getState().focusedPaneId).toBe("p2");
  });

  test("leaves focus alone when no earlier stop has an open pane", () => {
    const { store } = setup([pane("p1", "/a")]);
    useNavigator.getState().observe(place("p1", "/a", 1), NOW + 1_000_000);
    store.setState({ panes: [], panesByWorkspace: { w1: [] } });

    useNavigator.getState().focusedPaneClosed();

    expect(store.getState().focusedPaneId).toBe("p1");
  });
});

describe("naming the pane that takes a closing pane's place", () => {
  function visitThreePanes(): void {
    const start = NOW + 1_000_000;
    useNavigator.getState().observe(place("p1", "/a", 1), start);
    useNavigator.getState().observe(place("p2", "/b", 1), start + 10_000);
    useNavigator.getState().observe(place("p3", "/c", 1), start + 20_000);
  }

  test("is the pane of the nearest earlier stop, before anything has closed", () => {
    setup([pane("p1", "/a"), pane("p2", "/b"), pane("p3", "/c")]);
    visitThreePanes();

    expect(useNavigator.getState().closeSuccessor(["p3"])).toBe("p2");
  });

  test("skips a stop whose pane is closing too", () => {
    setup([pane("p1", "/a"), pane("p2", "/b"), pane("p3", "/c")]);
    visitThreePanes();

    expect(useNavigator.getState().closeSuccessor(["p3", "p2"])).toBe("p1");
  });

  test("is nothing when every earlier stop is closed or closing", () => {
    setup([pane("p1", "/a"), pane("p2", "/b"), pane("p3", "/c")]);
    visitThreePanes();

    expect(useNavigator.getState().closeSuccessor(["p1", "p2", "p3"])).toBeUndefined();
  });
});
