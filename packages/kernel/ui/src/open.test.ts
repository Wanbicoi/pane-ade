import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { emptyPaneDefinition, type Pane } from "@pane-ade/core";
import { CONTRACT_VERSION } from "@pane-ade/sdk";
import type { Opener, OpenRequest } from "@pane-ade/sdk/client";
import { open } from "./open.ts";
import { type ClientRuntime, createClientRuntime, getRuntime } from "./runtime.ts";
import { fakeTrpc } from "./test-support.ts";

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

const VIEW = { icon: "puzzle", title: () => "demo", View: () => null };

function pane(id: string, type: string, config: unknown, extra: Partial<Pane> = {}): Pane {
  return {
    id,
    surfaceId: "w1",
    type,
    config,
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
    ...extra,
  };
}

const workspace = {
  id: "w1",
  name: "workspace",
  host: "local",
  icon: "folder-open",
  path: "/w",
  createdAt: 0,
  updatedAt: 0,
};

const editorOpener: Opener = {
  kinds: ["file"],
  open: (target) => {
    if (target.kind !== "file") throw new Error("not a file");
    return {
      type: "editor",
      config: {
        path: target.path,
        ...(target.line !== undefined ? { line: target.line } : {}),
      },
      isSame: (candidate) => (candidate.config as { path?: string }).path === target.path,
      canReplace: (candidate) => (candidate.config as { dirty?: boolean }).dirty !== true,
    };
  },
};

function setup(
  panes: Pane[],
  options: {
    focused?: string;
    openers?: Opener[];
    stack?: { tabs: { pane: string }[]; active: string };
  } = {},
) {
  const trpc = fakeTrpc({ mutate: () => ({ id: "p_new" }) });
  runtime = createClientRuntime(
    [
      {
        id: "test",
        version: "0.1.0",
        contract: CONTRACT_VERSION,
        panes: {
          editor: emptyPaneDefinition("editor"),
          bar: emptyPaneDefinition("bar", { singleton: true }),
        },
        views: { editor: VIEW, bar: VIEW },
        activate(ctx) {
          for (const opener of options.openers ?? [editorOpener]) ctx.registerOpener(opener);
        },
      },
    ],
    {},
    [],
  );
  getRuntime().client.trpc = trpc.client;
  const onFloat = (candidate: Pane) => candidate.surfaceId === "f_1";
  getRuntime().client.store.setState({
    workspaces: [workspace],
    activeWorkspaceId: "w1",
    panes: panes.filter((candidate) => !onFloat(candidate)),
    surfacePanes: panes.filter(onFloat),
    focusedPaneId: options.focused ?? null,
    surfaces: {
      f_1: {
        id: "f_1",
        kind: "float",
        root: { type: "stack", tabs: [{ pane: "src" }], active: "src" },
        dx: 0,
        dy: 0,
        width: 560,
        height: 360,
        z: 1,
      },
      w1: {
        id: "w1",
        kind: "workspace",
        root: options.stack ? { type: "stack", ...options.stack } : null,
      },
    },
  });
  return trpc;
}

function file(path: string, extra: Partial<OpenRequest> = {}): OpenRequest {
  return { target: { kind: "file", path }, focus: false, ...extra };
}

describe("open: reveal what is already shown", () => {
  test("reveals the pane that shows the file instead of opening another", async () => {
    const trpc = setup([pane("p1", "editor", { path: "/w/a.ts" })]);
    expect(await open(file("/w/a.ts"))).toEqual({ ok: true, paneId: "p1" });
    expect(trpc.mutations).toEqual([]);
    expect(trpc.sent).toEqual([]);
  });

  test("brings a background tab forward even when the caller keeps focus", async () => {
    const trpc = setup(
      [pane("p1", "editor", { path: "/w/a.ts" }), pane("p2", "editor", { path: "/w/b.ts" })],
      { stack: { tabs: [{ pane: "p1" }, { pane: "p2" }], active: "p2" } },
    );
    await open(file("/w/a.ts"));
    expect(trpc.sent).toEqual([{ path: "pane.activate", input: { paneId: "p1" } }]);
  });

  test("leaves a tab that is already in front alone", async () => {
    const trpc = setup([pane("p1", "editor", { path: "/w/a.ts" })], {
      stack: { tabs: [{ pane: "p1" }], active: "p1" },
    });
    await open(file("/w/a.ts"));
    expect(trpc.sent).toEqual([]);
  });

  test("merges a requested line into the shown pane", async () => {
    const trpc = setup([pane("p1", "editor", { path: "/w/a.ts" })]);
    await open({ target: { kind: "file", path: "/w/a.ts", line: 7 }, focus: false });
    expect(trpc.sent).toEqual([
      { path: "pane.update", input: { paneId: "p1", config: { path: "/w/a.ts", line: 7 } } },
      {
        path: "pane.setView",
        input: {
          paneId: "p1",
          view: { path: "/w/a.ts", line: 7, col: 1 },
          restoredAt: expect.any(Number),
        },
      },
    ]);
  });

  test("prefers the focused pane over a newer one", async () => {
    setup(
      [
        pane("p1", "editor", { path: "/w/a.ts" }, { sort: 1 }),
        pane("p2", "editor", { path: "/w/a.ts" }, { sort: 9 }),
      ],
      {
        focused: "p1",
      },
    );
    expect(await open(file("/w/a.ts"))).toEqual({ ok: true, paneId: "p1" });
  });

  test("opens another pane when the caller asks for a duplicate", async () => {
    const trpc = setup([pane("p1", "editor", { path: "/w/a.ts" })]);
    await open(file("/w/a.ts", { duplicate: true, placement: "float" }));
    expect(trpc.mutations).toEqual([
      {
        path: "pane.create",
        input: { type: "editor", config: { path: "/w/a.ts" }, floating: true },
      },
    ]);
  });
});

describe("open: replace", () => {
  test("retargets the focused pane of the type", async () => {
    const trpc = setup([pane("p1", "editor", { path: "/w/a.ts" })], { focused: "p1" });
    expect(await open(file("/w/b.ts"))).toEqual({ ok: true, paneId: "p1" });
    expect(trpc.sent).toEqual([
      { path: "pane.update", input: { paneId: "p1", config: { path: "/w/b.ts" } } },
    ]);
  });

  test("skips a pane the opener says cannot be replaced", async () => {
    const trpc = setup([pane("p1", "editor", { path: "/w/a.ts", dirty: true })], { focused: "p1" });
    await open(file("/w/b.ts"));
    expect(trpc.sent).toEqual([]);
    expect(trpc.mutations).toEqual([
      { path: "pane.create", input: { type: "editor", config: { path: "/w/b.ts" } } },
    ]);
  });

  test("a pane target retargets the pane of its type that the same source opened", async () => {
    const trpc = setup([
      pane("list", "bar", {}),
      pane("d1", "editor", { key: "A-1" }, { openedBy: "list" }),
    ]);
    const request: OpenRequest = {
      target: { kind: "pane", type: "editor", config: { key: "A-2" } },
      from: { paneId: "list" },
      focus: false,
    };
    expect(await open(request)).toEqual({ ok: true, paneId: "d1" });
    expect(trpc.sent).toEqual([
      { path: "pane.update", input: { paneId: "d1", config: { key: "A-2" } } },
    ]);
  });

  test("a pane target leaves a pane that another source opened alone", async () => {
    const trpc = setup([
      pane("list", "bar", {}),
      pane("d1", "editor", { key: "A-1" }, { openedBy: "other" }),
    ]);
    await open({
      target: { kind: "pane", type: "editor", config: { key: "A-2" } },
      from: { paneId: "list" },
      focus: false,
    });
    expect(trpc.sent).toEqual([]);
    expect(trpc.mutations[0]?.path).toBe("pane.split");
  });

  test("splits beside the source when nothing can be replaced", async () => {
    const trpc = setup([pane("src", "bar", {})]);
    await open(file("/w/b.ts", { from: { paneId: "src" } }));
    expect(trpc.mutations).toEqual([
      {
        path: "pane.split",
        input: {
          paneId: "src",
          dir: "horizontal",
          type: "editor",
          config: { path: "/w/b.ts" },
        },
      },
    ]);
  });
});

describe("open: in a mobile view", () => {
  const showed = (paneId: string) => ({
    path: "mobile.update",
    input: { workspaceId: "w1", action: { kind: "show", paneId } },
  });

  test("reuses the workspace's pane that shows the file and shows it in the shared view", async () => {
    const trpc = setup([pane("p1", "editor", { path: "/w/a.ts" })]);
    getRuntime().client.store.setState({ shellMode: "mobile" });
    expect(await open(file("/w/a.ts"))).toEqual({ ok: true, paneId: "p1" });
    expect(trpc.mutations).toEqual([]);
    expect(trpc.sent).toEqual([showed("p1")]);
  });

  test("creates a silent tab of the workspace, never a split, and shows the new pane", async () => {
    const trpc = setup([pane("src", "bar", {})]);
    getRuntime().client.store.setState({ shellMode: "mobile" });
    await open(file("/w/b.ts", { from: { paneId: "src" }, placement: "split" }));
    expect(trpc.mutations).toEqual([
      {
        path: "pane.create",
        input: {
          type: "editor",
          config: { path: "/w/b.ts" },
          surfaceId: "w1",
          floating: false,
          activate: false,
          openedBy: "src",
        },
      },
    ]);
    expect(trpc.sent).toEqual([showed("p_new")]);
  });

  test("a request from a mobile preview is a mobile request even on the desktop", async () => {
    const trpc = setup([pane("pv", "mobile-preview", {})]);
    getRuntime().client.store.setState({ shellMode: "desktop" });
    await open(file("/w/b.ts", { from: { paneId: "pv" } }));
    expect(trpc.mutations.map((call) => call.input)).toEqual([
      {
        type: "editor",
        config: { path: "/w/b.ts" },
        surfaceId: "w1",
        floating: false,
        activate: false,
        openedBy: "pv",
      },
    ]);
    expect(getRuntime().client.store.getState().focusedPaneId).toBeNull();
  });

  test("a request that records no opened-by creates its pane with no openedBy", async () => {
    const trpc = setup([pane("src", "bar", {})]);
    await open(
      file("/w/b.ts", { from: { paneId: "src" }, placement: "float", recordOpenedBy: false }),
    );
    expect(trpc.mutations.map((call) => call.path)).toEqual(["pane.create"]);
    expect(trpc.mutations[0]?.input).toMatchObject({ floating: true });
    expect(trpc.mutations[0]?.input).not.toHaveProperty("openedBy");
  });

  test("a request that records opened-by by default records its source as openedBy", async () => {
    const trpc = setup([pane("src", "bar", {})]);
    await open(file("/w/b.ts", { from: { paneId: "src" }, placement: "float" }));
    expect(trpc.mutations[0]?.input).toMatchObject({ floating: true, openedBy: "src" });
  });

  test("a non-opener from a source the client no longer holds sends no openedBy", async () => {
    const trpc = setup([pane("other", "bar", {})]);
    await open(
      file("/w/b.ts", { from: { paneId: "p_gone" }, placement: "tab", recordOpenedBy: false }),
    );
    expect(trpc.mutations[0]?.input).not.toHaveProperty("openedBy");
  });
});

describe("open: place a new pane", () => {
  const source = pane("src", "bar", {});

  test("opens a tab of the source's stack", async () => {
    const trpc = setup([source]);
    await open(file("/w/b.ts", { from: { paneId: "src" }, placement: "tab" }));
    expect(trpc.mutations).toEqual([
      {
        path: "pane.addTab",
        input: {
          paneId: "src",
          type: "editor",
          config: { path: "/w/b.ts" },
        },
      },
    ]);
  });

  test("splits beside the source", async () => {
    const trpc = setup([source]);
    await open(file("/w/b.ts", { from: { paneId: "src" }, placement: "split" }));
    expect(trpc.mutations[0]?.path).toBe("pane.split");
  });

  test("creates without an anchor when the source is unknown", async () => {
    const trpc = setup([source]);
    await open(file("/w/c.ts", { from: { paneId: "gone" }, placement: "tab" }));
    expect(trpc.mutations.map((call) => call.path)).toEqual(["pane.create"]);
    expect(trpc.mutations.every((call) => !("paneId" in (call.input as object)))).toBe(true);
  });

  test("a source on a float has a stack: a tab joins it and a split divides it", async () => {
    const trpc = setup([pane("src", "bar", {}, { surfaceId: "f_1" })]);
    await open(file("/w/b.ts", { from: { paneId: "src" }, placement: "tab" }));
    await open(file("/w/c.ts", { from: { paneId: "src" }, placement: "split" }));
    expect(trpc.mutations.map((call) => call.path)).toEqual(["pane.addTab", "pane.split"]);
    expect(trpc.mutations.map((call) => (call.input as { paneId: string }).paneId)).toEqual([
      "src",
      "src",
    ]);
  });

  test("a float placement makes a new float even from a source on a float", async () => {
    const trpc = setup([pane("src", "bar", {}, { surfaceId: "f_1" })]);
    await open(file("/w/b.ts", { from: { paneId: "src" }, placement: "float" }));
    expect(trpc.mutations).toEqual([
      {
        path: "pane.create",
        input: { type: "editor", config: { path: "/w/b.ts" }, floating: true, openedBy: "src" },
      },
    ]);
  });

  test("a pane that shows the target on a float is revealed, not opened again", async () => {
    const trpc = setup([pane("src", "editor", { path: "/w/a.ts" }, { surfaceId: "f_1" })]);
    expect(await open(file("/w/a.ts"))).toEqual({ ok: true, paneId: "src" });
    expect(trpc.mutations).toEqual([]);
  });

  test("a tab with nothing to join is a silent tab of the outermost stack", async () => {
    const trpc = setup([]);
    await open(file("/w/b.ts", { placement: "tab" }));
    expect(trpc.mutations).toMatchObject([{ path: "pane.create", input: { activate: false } }]);
  });

  test("a split with nothing to join is created without a silent flag", async () => {
    const trpc = setup([]);
    await open(file("/w/c.ts", { placement: "split" }));
    expect(trpc.mutations).toHaveLength(1);
    expect(trpc.mutations[0]?.input).not.toHaveProperty("activate");
  });

  test("a pane opened from an unknown source records no opener", async () => {
    const trpc = setup([]);
    await open(file("/w/c.ts", { from: { paneId: "gone" }, placement: "tab" }));
    expect(trpc.mutations.map((call) => call.input)).toEqual([
      { type: "editor", config: { path: "/w/c.ts" }, activate: false },
    ]);
  });
});

describe("open: follow the chain", () => {
  const source = pane("follow-src", "bar", {});

  test("the first follow open splits beside the source and starts the chain", async () => {
    const trpc = setup([source]);
    await open(file("/w/b.md", { from: { paneId: "follow-src" }, placement: "follow" }));
    expect(trpc.mutations.map((call) => call.path)).toEqual(["pane.split"]);
  });

  test("a later follow open tabs on the pane the chain opened, wherever it sits", async () => {
    const trpc = setup([source]);
    await open(file("/w/b.md", { from: { paneId: "follow-src" }, placement: "follow" }));
    // The split made p_new; the user has moved it, so it now lives in a stack of its own.
    getRuntime().client.store.setState({
      panes: [source, pane("p_new", "editor", { path: "/w/b.md" })],
    });
    await open(file("/w/c.md", { from: { paneId: "follow-src" }, placement: "follow" }));
    expect(trpc.mutations[1]).toEqual({
      path: "pane.addTab",
      input: { paneId: "p_new", type: "editor", config: { path: "/w/c.md" } },
    });
  });

  test("a chain whose last pane is gone starts again with a split", async () => {
    const trpc = setup([source]);
    await open(file("/w/b.md", { from: { paneId: "follow-src" }, placement: "follow" }));
    // p_new is never added to the client state, so it is not a live tip.
    await open(file("/w/c.md", { from: { paneId: "follow-src" }, placement: "follow" }));
    expect(trpc.mutations.map((call) => call.path)).toEqual(["pane.split", "pane.split"]);
  });

  test("a follow open with no source is a silent tab, as a tab is", async () => {
    const trpc = setup([]);
    await open(file("/w/c.md", { placement: "follow" }));
    expect(trpc.mutations[0]?.input).toEqual({
      type: "editor",
      config: { path: "/w/c.md" },
      activate: false,
    });
  });
});

describe("open: targets", () => {
  test("a relative link resolves from the asking pane's file", async () => {
    const trpc = setup([pane("src", "bar", {})]);
    await open({
      target: { kind: "file", path: "./b.ts", line: 3 },
      from: { paneId: "src", path: "/w/src/a.ts" },
      placement: "tab",
      focus: false,
    });
    expect(trpc.mutations[0]?.input).toMatchObject({
      config: { path: "/w/src/b.ts", line: 3 },
      paneId: "src",
    });
  });

  test("a file is contained only by a workspace on the asking workspace's host", async () => {
    const seen: Array<string | undefined> = [];
    const capture: Opener = {
      kinds: ["file"],
      open: (target) => {
        if (target.kind !== "file") throw new Error("not a file");
        seen.push(target.workspaceId);
        return { type: "editor", config: { path: target.path } };
      },
    };
    setup([], { openers: [capture] });
    getRuntime().client.store.setState({
      workspaces: [
        { ...workspace, id: "w1", host: "local", icon: "folder-open", path: "/srv/app" },
        { ...workspace, id: "w2", host: "troy", icon: "folder-open", path: "/srv/app" },
      ],
    });
    await open(file("/srv/app/a.ts", { from: { workspaceId: "w2" } }));
    await open(file("/srv/app/a.ts", { from: { workspaceId: "w1" } }));
    expect(seen).toEqual(["w2", "w1"]);
  });

  test("a view selects only the openers of that view", async () => {
    const diffOpener: Opener = {
      kinds: ["file"],
      view: "diff",
      open: (target) => ({
        type: "editor",
        config: { diff: target.kind === "file" ? target.path : "" },
      }),
    };
    const trpc = setup([], { openers: [editorOpener, diffOpener] });
    await open(file("/w/a.ts", { view: { id: "diff" } }));
    expect(trpc.mutations[0]?.input).toMatchObject({ config: { diff: "/w/a.ts" } });
  });

  test("a singleton pane type is revealed, not created twice", async () => {
    const trpc = setup([pane("p1", "bar", {})]);
    const request: OpenRequest = { target: { kind: "pane", type: "bar" }, focus: false };
    expect(await open(request)).toEqual({ ok: true, paneId: "p1" });
    expect(trpc.mutations).toEqual([]);
  });

  test("a pane type that is not a singleton is created each time", async () => {
    const trpc = setup([pane("p1", "editor", {})]);
    await open({ target: { kind: "pane", type: "editor" }, focus: false });
    expect(trpc.mutations[0]?.path).toBe("pane.create");
  });
});

describe("open: failure", () => {
  test("returns the message, and reports it unless the caller shows it inline", async () => {
    setup([]);
    const inline = await open({
      target: { kind: "url", url: "javascript:alert(1)" },
      inline: true,
    });
    expect(inline).toEqual({ ok: false, message: "refusing to open link: javascript:alert(1)" });
  });

  test("fails when no opener claims the target", async () => {
    setup([], { openers: [] });
    expect(await open(file("/w/a.ts", { inline: true }))).toEqual({
      ok: false,
      message: "no pane registered an opener for file",
    });
  });

  test("opens a file outside every workspace", async () => {
    setup([]);
    const result = await open(file("/elsewhere/a.ts", { inline: true }));
    expect(result.ok).toBe(true);
  });

  test("an unknown pane type fails", async () => {
    setup([]);
    expect(await open({ target: { kind: "pane", type: "nope" }, inline: true })).toEqual({
      ok: false,
      message: "unknown pane type: nope",
    });
  });
});

describe("open: the line an open lands on", () => {
  const setViews = (sent: { path: string; input?: unknown }[]) =>
    sent.filter((call) => call.path === "pane.setView").map((call) => call.input);

  test("stamps the shown pane with the line, even when it already shows that line", async () => {
    const trpc = setup([pane("p1", "editor", { path: "/w/a.ts", line: 3 })]);
    const result = await open({
      target: { kind: "file", path: "/w/a.ts", line: 3, col: 2 },
      focus: false,
    });
    expect(result).toEqual({ ok: true, paneId: "p1" });
    expect(setViews(trpc.sent)).toEqual([
      {
        paneId: "p1",
        view: { path: "/w/a.ts", line: 3, col: 2 },
        restoredAt: expect.any(Number),
      },
    ]);
  });

  test("stamps a retargeted pane and a new pane with the line", async () => {
    const retarget = setup([pane("p1", "editor", { path: "/w/b.ts" })]);
    await open({ target: { kind: "file", path: "/w/a.ts", line: 5 }, focus: false });
    expect(setViews(retarget.sent)).toEqual([
      { paneId: "p1", view: { path: "/w/a.ts", line: 5, col: 1 }, restoredAt: expect.any(Number) },
    ]);

    const created = setup([]);
    await open({ target: { kind: "file", path: "/w/a.ts", line: 5 }, focus: false });
    expect(setViews(created.sent)).toEqual([
      {
        paneId: "p_new",
        view: { path: "/w/a.ts", line: 5, col: 1 },
        restoredAt: expect.any(Number),
      },
    ]);
  });

  test("an open without a line stamps nothing", async () => {
    const trpc = setup([pane("p1", "editor", { path: "/w/a.ts" })]);
    await open(file("/w/a.ts"));
    expect(setViews(trpc.sent)).toEqual([]);
  });
});
