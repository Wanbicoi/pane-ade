import { afterEach, describe, expect, test } from "bun:test";
import { CONTRACT_VERSION, emptyPaneDefinition } from "@pane-ade/sdk";
import type { ClientManifest } from "@pane-ade/sdk/client";
import type { ClientRuntime, Pane } from "@pane-ade/ui";
import { createTestRuntime } from "@pane-ade/ui/test-support";
import { labelOf, nextPlace } from "./place.ts";

let runtime: ClientRuntime | null = null;

afterEach(() => {
  runtime?.disposeAll();
  runtime = null;
});

function pane(id: string, type: string, config: unknown, surfaceId = "w1"): Pane {
  return {
    id,
    surfaceId,
    type,
    config,
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

function Empty(): null {
  return null;
}

const VIEW = (title: string) => ({ icon: "puzzle", title: () => title, View: Empty });

const PANES: ClientManifest = {
  id: "demo",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: {
    editor: emptyPaneDefinition("editor"),
    explorer: emptyPaneDefinition("explorer"),
    terminal: emptyPaneDefinition("terminal"),
    navigator: emptyPaneDefinition("navigator"),
  },
  views: {
    editor: VIEW("editor"),
    explorer: VIEW("explorer"),
    terminal: VIEW("terminal"),
    navigator: VIEW("navigator"),
  },
};

function setup(panes: Pane[], focusedPaneId: string | null) {
  runtime = createTestRuntime([PANES]);
  runtime.client.store.setState({
    panes,
    focusedPaneId,
    surfaces: {
      w1: { id: "w1", kind: "workspace", root: null },
      f_1: { id: "f_1", kind: "float", root: null, dx: 0, dy: 0, width: 560, height: 360, z: 1 },
    },
  });
  return runtime.client.store;
}

describe("labelOf", () => {
  test("names a file by its last part and adds the line", () => {
    expect(labelOf("editor", { path: "/w/src/EditorPane.tsx" }, { line: 204, col: 1 })).toBe(
      "EditorPane.tsx:204",
    );
  });

  test("names a pane without a target by its title and adds the focused row", () => {
    expect(labelOf("explorer", {}, { expanded: [""], focus: "src/a/b.ts" })).toBe(
      "explorer · b.ts",
    );
  });

  test("names a URL by its host and a range as it is", () => {
    expect(labelOf("web", { url: "https://example.com/docs?q=1" }, null)).toBe("example.com");
    expect(labelOf("explorer", { range: "main...HEAD" }, null)).toBe("main...HEAD");
  });
});

describe("nextPlace", () => {
  test("the first time it is the focused pane's config and view", () => {
    const store = setup([pane("p1", "editor", { path: "/w/a.ts" })], "p1");
    store.getState().setView("p1", { view: { path: "/w/a.ts", line: 7, col: 2 } });

    expect(nextPlace(store.getState(), null, null).place).toEqual({
      paneType: "editor",
      paneId: "p1",
      workspaceId: "w1",
      config: { path: "/w/a.ts" },
      view: { path: "/w/a.ts", line: 7, col: 2 },
      label: "a.ts:7",
    });
  });

  test("a file opened in a pane that has no focus is the place, not the focused pane", () => {
    const editor = pane("p1", "editor", { path: "/w/a.ts" });
    const explorer = pane("p2", "explorer", { range: "main" });
    const store = setup([editor, explorer], "p2");
    const before = nextPlace(store.getState(), null, null).signatures;

    store.setState({ panes: [pane("p1", "editor", { path: "/w/b.ts" }), explorer] });

    expect(nextPlace(store.getState(), before, "p2").place?.label).toBe("b.ts");
  });

  test("a changed config beats a changed view", () => {
    const editor = pane("p1", "editor", { path: "/w/a.ts" });
    const explorer = pane("p2", "explorer", { range: "main" });
    const store = setup([editor, explorer], "p2");
    const before = nextPlace(store.getState(), null, null).signatures;

    store.getState().setView("p2", { view: { focus: "src/x.ts" } });
    expect(nextPlace(store.getState(), before, "p2").place?.paneId).toBe("p2");

    store.setState({ panes: [pane("p1", "editor", { path: "/w/b.ts" }), explorer] });
    expect(nextPlace(store.getState(), before, "p2").place?.paneId).toBe("p1");
  });

  test("a focus move alone is the focused pane, so every pane visit is a place", () => {
    const store = setup(
      [pane("p1", "editor", { path: "/w/a.ts" }), pane("p2", "editor", { path: "/w/b.ts" })],
      "p1",
    );
    const before = nextPlace(store.getState(), null, null).signatures;

    store.setState({ focusedPaneId: "p2" });

    expect(nextPlace(store.getState(), before, "p1").place?.label).toBe("b.ts");
  });

  test("the same focus with nothing changed is nothing", () => {
    const store = setup([pane("p1", "editor", { path: "/w/a.ts" })], "p1");
    const before = nextPlace(store.getState(), null, null).signatures;

    expect(nextPlace(store.getState(), before, "p1").place).toBeNull();
  });

  test("a pane with nothing to restore is a place too when it is focused", () => {
    const store = setup([pane("t1", "terminal", {})], "t1");

    expect(nextPlace(store.getState(), null, null).place?.paneId).toBe("t1");
  });

  test("is nothing for no focus, a floating pane, the bar or the navigator itself", () => {
    const none = setup([pane("p1", "editor", { path: "/a" })], null);
    expect(nextPlace(none.getState(), null, null).place).toBeNull();
    const floating = setup([pane("p1", "editor", { path: "/a" }, "f_1")], "p1");
    expect(nextPlace(floating.getState(), null, null).place).toBeNull();
    const bar = setup([pane("b1", "bar", {})], "b1");
    expect(nextPlace(bar.getState(), null, null).place).toBeNull();
    const own = setup([pane("n1", "navigator", { path: "/a" })], "n1");
    expect(nextPlace(own.getState(), null, null).place).toBeNull();
  });
});
