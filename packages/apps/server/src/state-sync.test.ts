import { describe, expect, test } from "bun:test";
import type { ConfigService } from "@pane-ade/config";
import type { Pane, Surface } from "@pane-ade/core";
import { EMPTY_MOBILE_VIEW, type MobileView } from "@pane-ade/core/mobile-view";
import type { ConfigPush, Snapshot } from "@pane-ade/protocol";
import type { PaneAdeServices } from "./services.ts";
import { StateSync } from "./state-sync.ts";

interface Sent {
  method: string;
  params: unknown;
}

const CONFIG: ConfigPush = {
  keymap: { leader: "space", timeoutMs: 1000, bindings: {} },
  sections: {},
  customCss: false,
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

const workspaceSurface = (id: string): Surface => ({ id, kind: "workspace", root: null });

interface SurfaceRead {
  surface: Surface;
  error?: string;
}

interface FakeServices {
  workspaces: {
    list: () => Promise<unknown[]>;
    getActiveId: () => Promise<string | null>;
  };
  surfaces: {
    read: (surfaceId: string) => Promise<SurfaceRead | null>;
    readAll: () => Promise<SurfaceRead[]>;
  };
  layout: {
    listPanes: (surfaceId: string) => Promise<Pane[]>;
    listAllPanes: () => Promise<Pane[]>;
    getMobileView?: (workspaceId: string) => Promise<MobileView>;
    listMobileViews?: () => Promise<Record<string, MobileView>>;
  };
  dock: { heal: () => Promise<void> };
}

function services(overrides: Partial<FakeServices> = {}): FakeServices {
  return {
    workspaces: { list: async () => [], getActiveId: async () => null },
    dock: { heal: async () => {} },
    ...overrides,
    surfaces: {
      read: async (surfaceId) => ({ surface: workspaceSurface(surfaceId) }),
      readAll: async () => [],
      ...overrides.surfaces,
    },
    layout: {
      listPanes: async () => [],
      listAllPanes: async () => [],
      getMobileView: async () => EMPTY_MOBILE_VIEW,
      listMobileViews: async () => ({}),
      ...overrides.layout,
    },
  };
}

function stateSync(fake: FakeServices) {
  const sent: Sent[] = [];
  const sync = new StateSync(
    fake as unknown as PaneAdeServices,
    { snapshot: () => CONFIG } as unknown as ConfigService,
    (method, params) => sent.push({ method, params }),
  );
  return { sync, sent };
}

function revs(sent: Sent[]): number[] {
  return sent.map((message) => (message.params as { rev: number }).rev);
}

describe("state revisions", () => {
  test("a snapshot reads the current revision without taking one", async () => {
    const { sync } = stateSync(services());

    expect(((await sync.snapshot()) as Snapshot).rev).toBe(0);
    await sync.syncSurface("w1");
    expect((await sync.snapshot()).rev).toBe(3);
  });

  test("a workspace surface projection sends panes, the surface, then the mobile view with increasing revisions", async () => {
    const { sync, sent } = stateSync(
      services({
        layout: {
          listPanes: async (surfaceId) => [pane("p1", surfaceId)],
          listAllPanes: async () => [],
        },
      }),
    );

    await sync.syncSurface("w1");

    expect(sent.map((message) => message.method)).toEqual([
      "state.panes",
      "state.surface",
      "state.mobile",
    ]);
    expect(revs(sent)).toEqual([1, 2, 3]);
    expect(sent[0]?.params).toEqual({
      rev: 1,
      surfaceId: "w1",
      panes: [pane("p1", "w1")],
    });
    expect(sent[1]?.params).toEqual({ rev: 2, surface: workspaceSurface("w1") });
    expect(sent[2]?.params).toEqual({ rev: 3, workspaceId: "w1", view: EMPTY_MOBILE_VIEW });
  });

  test("an unreadable tree is emitted with its error instead of failing the projection", async () => {
    const message = "layout of surface w1 is unreadable: bad json; reset the layout to recover";
    const { sync, sent } = stateSync(
      services({
        surfaces: {
          read: async (surfaceId) => ({ surface: workspaceSurface(surfaceId), error: message }),
          readAll: async () => [],
        },
        layout: {
          listPanes: async (surfaceId) => [pane("p1", surfaceId)],
          listAllPanes: async () => [],
        },
      }),
    );

    await sync.syncSurface("w1");

    expect(sent.map((entry) => entry.method)).toEqual([
      "state.panes",
      "state.surface",
      "state.mobile",
    ]);
    expect(sent[1]?.params).toEqual({
      rev: 2,
      surface: workspaceSurface("w1"),
      layoutError: { surfaceId: "w1", message },
    });
  });

  test("a dock side projection heals the dock, sends its panes and its surface, and no mobile view", async () => {
    const left: Surface = { id: "dock:left", kind: "dock", side: "left", order: 0, root: null };
    const healed: string[] = [];
    const { sync, sent } = stateSync(
      services({
        surfaces: { read: async () => ({ surface: left }), readAll: async () => [] },
        layout: {
          listPanes: async () => [pane("d1", "dock:left")],
          listAllPanes: async () => [],
        },
        dock: { heal: async () => void healed.push("heal") },
      }),
    );

    await sync.syncSurface("dock:left");

    expect(healed).toEqual(["heal"]);
    expect(sent).toEqual([
      {
        method: "state.panes",
        params: { rev: 1, surfaceId: "dock:left", panes: [pane("d1", "dock:left")] },
      },
      { method: "state.surface", params: { rev: 2, surface: left } },
    ]);
  });

  test("a float projection sends its surface with its geometry before its panes, and no mobile view", async () => {
    const float: Surface = {
      id: "f_1",
      kind: "float",
      root: null,
      dx: 24,
      dy: 24,
      width: 560,
      height: 360,
      z: 2,
    };
    const { sync, sent } = stateSync(
      services({
        surfaces: { read: async () => ({ surface: float }), readAll: async () => [] },
        layout: {
          listPanes: async () => [pane("f1", "f_1")],
          listAllPanes: async () => [],
        },
      }),
    );

    await sync.syncSurface("f_1");

    expect(sent).toEqual([
      { method: "state.surface", params: { rev: 1, surface: float } },
      { method: "state.panes", params: { rev: 2, surfaceId: "f_1", panes: [pane("f1", "f_1")] } },
    ]);
  });

  test("a surface that is gone is announced as removed", async () => {
    const { sync, sent } = stateSync(
      services({ surfaces: { read: async () => null, readAll: async () => [] } }),
    );

    await sync.syncSurface("ws_gone");

    expect(sent).toEqual([{ method: "state.surfaceRemoved", params: { rev: 1, id: "ws_gone" } }]);
  });

  test("a snapshot carries every surface and every pane, and the active surface's error", async () => {
    const left: Surface = { id: "dock:left", kind: "dock", side: "left", order: 0, root: null };
    const { sync } = stateSync(
      services({
        workspaces: { list: async () => [], getActiveId: async () => "w1" },
        surfaces: {
          read: async () => null,
          readAll: async () => [
            { surface: workspaceSurface("w1"), error: "unreadable" },
            { surface: left },
          ],
        },
        layout: {
          listPanes: async () => [],
          listAllPanes: async () => [pane("p1", "w1"), pane("d1", "dock:left")],
        },
      }),
    );

    const snapshot = await sync.snapshot();

    expect(Object.keys(snapshot.surfaces).sort()).toEqual(["dock:left", "w1"]);
    expect(snapshot.panes.map((entry) => entry.id)).toEqual(["p1", "d1"]);
    expect(snapshot.layoutError).toEqual({ surfaceId: "w1", message: "unreadable" });
  });

  test("a snapshot push carries the last revision", async () => {
    const { sync, sent } = stateSync(services());
    await sync.syncSurface("w1");

    await sync.syncSnapshot();

    const last = sent.at(-1) as Sent;
    expect(last.method).toBe("state.snapshot");
    expect((last.params as Snapshot).rev).toBe(3);
  });

  test("a config push is not a state revision", () => {
    const { sync, sent } = stateSync(services());

    sync.syncConfig();

    expect(sent).toEqual([{ method: "state.config", params: CONFIG }]);
  });
});

describe("state serialization", () => {
  test("a second projection waits for the first one to send", async () => {
    const events: string[] = [];
    let release: (panes: Pane[]) => void = () => {};
    const sync = new StateSync(
      services({
        surfaces: {
          read: async (surfaceId) => {
            events.push(`surface:${surfaceId}`);
            return { surface: workspaceSurface(surfaceId) };
          },
          readAll: async () => [],
        },
        layout: {
          listPanes: async (surfaceId) => {
            events.push(`read:${surfaceId}`);
            if (surfaceId === "w1") {
              return new Promise<Pane[]>((resolve) => {
                release = resolve;
              });
            }
            return [];
          },
          listAllPanes: async () => [],
        },
      }) as unknown as PaneAdeServices,
      { snapshot: () => CONFIG } as unknown as ConfigService,
      (method) => events.push(`send:${method}`),
    );

    const first = sync.syncSurface("w1");
    const second = sync.syncSurface("w2");
    for (let tick = 0; tick < 10; tick++) await Promise.resolve();
    expect(events).toEqual(["surface:w1", "read:w1"]);

    release([]);
    await Promise.all([first, second]);

    expect(events).toEqual([
      "surface:w1",
      "read:w1",
      "send:state.panes",
      "send:state.surface",
      "send:state.mobile",
      "surface:w2",
      "read:w2",
      "send:state.panes",
      "send:state.surface",
      "send:state.mobile",
    ]);
  });

  test("a failed projection does not block or consume a revision", async () => {
    let fail = true;
    const { sync, sent } = stateSync(
      services({
        layout: {
          listPanes: async () => {
            if (fail) throw new Error("database is locked");
            return [];
          },
          listAllPanes: async () => [],
        },
      }),
    );

    await expect(sync.syncSurface("w1")).rejects.toThrow("database is locked");
    fail = false;
    await sync.syncSurface("w1");

    expect(revs(sent)).toEqual([1, 2, 3]);
  });
});
