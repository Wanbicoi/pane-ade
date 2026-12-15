import { describe, expect, spyOn, test } from "bun:test";
import type { ConfigService } from "@pane-ade/config";
import type { Pane, Surface } from "@pane-ade/core";
import { ViewStore } from "@pane-ade/layout";
import type { ConfigPush } from "@pane-ade/protocol";
import type { PanePublisher } from "@pane-ade/sdk/server";
import { startLiveSync } from "./live-sync.ts";
import type { PaneAdeServices } from "./services.ts";
import { WsHub } from "./ws.ts";

interface Frame {
  method: string;
  params?: unknown;
}

const CONFIG: ConfigPush = {
  keymap: { leader: "space", timeoutMs: 1000, bindings: {} },
  sections: {},
  customCss: false,
};

const LEFT: Surface = { id: "dock:left", kind: "dock", side: "left", order: 0, root: null };
const FLOAT: Surface = {
  id: "f_1",
  kind: "float",
  root: null,
  dx: 0,
  dy: 0,
  width: 560,
  height: 360,
  z: 1,
};

function pane(id: string, surfaceId: string): Pane {
  return {
    id,
    surfaceId,
    type: "terminal",
    config: {},
    sort: 0,
    createdAt: 0,
    updatedAt: 0,
  };
}

class FakeClient {
  readyState = 1;
  readonly frames: Frame[] = [];

  send(data: string): void {
    this.frames.push(JSON.parse(data) as Frame);
  }

  close(): void {
    this.readyState = 3;
  }

  methods(): string[] {
    return this.frames.map((frame) => frame.method);
  }
}

type Listener<T> = (value: T) => void;

function listen<T>() {
  const listeners = new Set<Listener<T>>();
  return {
    onChange(listener: Listener<T>): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit(value: T): void {
      for (const listener of listeners) listener(value);
    },
  };
}

function harness() {
  const surfaces = listen<string>();
  const workspaces = listen<void>();
  const config = listen<void>();
  const customCss = listen<boolean>();
  const files = listen<{ workspaceId: string; paths: string[] }>();
  const views = new ViewStore();
  const dockPanes: Pane[] = [];
  const wired: ((method: string, params: unknown) => void)[] = [];
  const started: boolean[] = [];

  const services = {
    surfaces: {
      ...surfaces,
      read: async (surfaceId: string) => ({
        surface:
          surfaceId === LEFT.id
            ? LEFT
            : surfaceId === FLOAT.id
              ? FLOAT
              : ({ id: surfaceId, kind: "workspace", root: null } as Surface),
      }),
      readAll: async () => [],
    },
    layout: {
      listPanes: async (surfaceId: string) => (surfaceId === LEFT.id ? dockPanes : []),
      listAllPanes: async () => dockPanes,
      getMobileView: async () => ({ history: [], index: -1 }),
      listMobileViews: async () => ({}),
    },
    dock: { heal: async () => {} },
    workspaces: { ...workspaces, list: async () => [], getActiveId: async () => null },
    fileWatcher: files,
    views,
    panePublishers: [
      {
        wire: (send: (method: string, params: unknown) => void) => {
          wired.push(send);
        },
      },
    ] as unknown as readonly PanePublisher[],
  };

  const configService = {
    snapshot: () => CONFIG,
    onConfigChange: config.onChange,
    onCustomCssChange: customCss.onChange,
    start: () => started.push(true),
  } as unknown as ConfigService;

  const hub = new WsHub();
  const client = new FakeClient();
  hub.clients.add(client);
  const state = startLiveSync({
    hub,
    services: services as unknown as PaneAdeServices,
    configService,
  });
  return {
    client,
    config,
    customCss,
    files,
    surfaces,
    state,
    views,
    dockPanes,
    started,
    wired,
    workspaces,
    // NOTE: A snapshot enqueues behind every pending projection, so awaiting it
    // drains the queue the listeners filled.
    async flush() {
      await state.snapshot();
    },
  };
}

describe("live sync", () => {
  test("a pane's view state is pushed on its own topic and nothing else", async () => {
    const live = harness();

    live.views.set({ paneId: "p1", view: { line: 4 } });
    live.views.set({ paneId: "p1", view: { line: 4 } });
    await live.flush();

    expect(live.client.frames).toEqual([
      { method: "state.view", params: { paneId: "p1", view: { line: 4 } } },
    ]);
  });

  test("a view state follows a pane push that is still in flight", async () => {
    const live = harness();

    live.surfaces.emit("w1");
    live.views.set({ paneId: "p1", view: { line: 4 } });
    await live.flush();

    expect(live.client.methods()).toEqual([
      "state.panes",
      "state.surface",
      "state.mobile",
      "state.view",
    ]);
  });

  test("a client that connects later gets the view state of panes that exist, and the rest is forgotten", async () => {
    const live = harness();
    live.dockPanes.push(pane("p1", LEFT.id));
    live.views.set({ paneId: "p1", view: { line: 4 }, restoredAt: 7 });
    live.views.set({ paneId: "closed", view: { line: 9 } });
    const late = new FakeClient();
    const hub = new WsHub();
    hub.attachState(live.state);

    await hub.open(late);

    expect(late.methods()).toEqual(["state.config", "state.snapshot", "state.view"]);
    expect(late.frames[2]?.params).toEqual({ paneId: "p1", view: { line: 4 }, restoredAt: 7 });
    expect(live.views.all().map((entry) => entry.paneId)).toEqual(["p1"]);
  });

  test("a workspace surface change pushes its panes, surface and mobile view", async () => {
    const live = harness();

    live.surfaces.emit("w1");
    await live.flush();

    expect(live.client.methods()).toEqual(["state.panes", "state.surface", "state.mobile"]);
    expect(live.client.frames[0]).toEqual({
      method: "state.panes",
      params: { rev: 1, surfaceId: "w1", panes: [] },
    });
  });

  test("a dock side change pushes its panes and surface, and no mobile view", async () => {
    const live = harness();

    live.surfaces.emit(LEFT.id);
    await live.flush();

    expect(live.client.methods()).toEqual(["state.panes", "state.surface"]);
    expect(live.client.frames[1]).toEqual({
      method: "state.surface",
      params: { rev: 2, surface: LEFT },
    });
  });

  test("a float change pushes its surface before its panes, and no mobile view", async () => {
    const live = harness();

    live.surfaces.emit(FLOAT.id);
    await live.flush();

    expect(live.client.methods()).toEqual(["state.surface", "state.panes"]);
  });

  test("a workspace list change pushes a snapshot", async () => {
    const live = harness();

    live.workspaces.emit();
    await live.flush();

    expect(live.client.methods()).toEqual(["state.snapshot"]);
  });

  test("a config reload pushes only the config", async () => {
    const live = harness();

    live.config.emit();
    await live.flush();

    expect(live.client.frames).toEqual([{ method: "state.config", params: CONFIG }]);
  });

  test("a custom css change is broadcast as presence", async () => {
    const live = harness();

    live.customCss.emit(true);

    expect(live.client.frames).toEqual([
      { method: "config.customCssChanged", params: { present: true } },
    ]);
  });

  test("files that changed on disk are broadcast", () => {
    const live = harness();

    live.files.emit({ workspaceId: "w1", paths: ["/tmp/a.md"] });

    expect(live.client.frames).toEqual([
      { method: "file.changed", params: { workspaceId: "w1", paths: ["/tmp/a.md"] } },
    ]);
  });

  test("pane publishers send through the hub", () => {
    const live = harness();
    const send = live.wired[0];
    expect(send).toBeDefined();

    send?.("terminal.output", { paneId: "p1", data: "hi", seq: 1 });

    expect(live.client.methods()).toEqual(["terminal.output"]);
  });

  test("the config watchers are started", () => {
    expect(harness().started).toEqual([true]);
  });
});

describe("live sync failures", () => {
  test("a failing projection is logged and does not stop later pushes", async () => {
    const warned = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const live = harness();
      let fail = true;
      const services = {
        surfaces: {
          ...live.surfaces,
          read: async (surfaceId: string) => ({
            surface: { id: surfaceId, kind: "workspace", root: null } as Surface,
          }),
          readAll: async () => [],
        },
        layout: {
          listPanes: async (surfaceId: string) => {
            if (fail && surfaceId === "w1") throw new Error("layout read failed");
            return [pane("p1", surfaceId)];
          },
          listAllPanes: async () => [],
          getMobileView: async () => ({ history: [], index: -1 }),
          listMobileViews: async () => ({}),
        },
        dock: { heal: async () => {} },
        workspaces: { ...live.workspaces, list: async () => [], getActiveId: async () => null },
        fileWatcher: live.files,
        views: live.views,
        panePublishers: [],
      };
      const hub = new WsHub();
      const client = new FakeClient();
      hub.clients.add(client);
      const state = startLiveSync({
        hub,
        services: services as unknown as PaneAdeServices,
        configService: {
          snapshot: () => CONFIG,
          onConfigChange: () => () => {},
          onCustomCssChange: () => () => {},
          start: () => {},
        } as unknown as ConfigService,
      });

      services.surfaces.emit("w1");
      await state.snapshot();
      fail = false;
      services.surfaces.emit("w1");
      await state.snapshot();

      expect(client.methods()).toEqual(["state.panes", "state.surface", "state.mobile"]);
      expect(warned.mock.calls.flat().join(" ")).toContain("layout read failed");
    } finally {
      warned.mockRestore();
    }
  });
});
