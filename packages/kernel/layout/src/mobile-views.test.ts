import { describe, expect, test } from "bun:test";
import {
  dockSurfaceId,
  emptyDockSurfaces,
  emptyPaneDefinition,
  type PaneRegistry,
} from "@pane-ade/core";
import { openDatabase } from "@pane-ade/db";
import { createTestServices, createTestTables } from "./test-support.ts";

const registry: PaneRegistry = { alpha: emptyPaneDefinition("alpha") };

async function setup() {
  const db = openDatabase(":memory:");
  await createTestTables(db);
  const services = createTestServices(db, registry);
  await services.operations.run([dockSurfaceId("left")], (op) =>
    op.transaction((trx) => services.surfaces.createDockSurfacesIn(trx, emptyDockSurfaces([]))),
  );
  const make = async (surfaceId: string) =>
    (await services.layout.createPane({ surfaceId, type: "alpha" })).id;
  const ids = {
    p1: await make("w_1"),
    p2: await make("w_1"),
    p3: await make("w_2"),
    dock: await make(dockSurfaceId("left")),
  };
  const changed: string[] = [];
  services.surfaces.onChange((surfaceId) => changed.push(surfaceId));
  return { ...services, changed, ids };
}

describe("a workspace's mobile view", () => {
  test("is empty before a phone showed anything", async () => {
    const { layout } = await setup();
    expect(await layout.getMobileView("w_1")).toEqual({ history: [], index: -1 });
  });

  test("keeps what a phone showed, for the next phone", async () => {
    const { layout, ids } = await setup();
    await layout.applyMobileAction("w_1", { kind: "show", paneId: ids.p1 });
    await layout.applyMobileAction("w_1", { kind: "show", paneId: ids.p2 });
    await layout.applyMobileAction("w_1", { kind: "back" });
    expect(await layout.getMobileView("w_1")).toEqual({
      history: [ids.p1, ids.p2],
      index: 0,
    });
    expect(await layout.listMobileViews()).toEqual({
      w_1: { history: [ids.p1, ids.p2], index: 0 },
    });
  });

  test("announces the workspace whose view changed", async () => {
    const { layout, changed, ids } = await setup();
    changed.length = 0;
    await layout.applyMobileAction("w_1", { kind: "show", paneId: ids.p1 });
    expect(changed).toEqual(["w_1"]);
  });

  test("shows a pane of the workspace or of the dock, and refuses another workspace's", async () => {
    const { layout, ids } = await setup();
    await layout.applyMobileAction("w_1", { kind: "show", paneId: ids.dock });
    await expect(layout.applyMobileAction("w_1", { kind: "show", paneId: ids.p3 })).rejects.toThrow(
      "is not in workspace w_1",
    );
    expect((await layout.getMobileView("w_1")).history).toEqual([ids.dock]);
  });

  test("drops a closed pane from the view, from the desktop or the phone alike", async () => {
    const { layout, changed, ids, removePane } = await setup();
    await layout.applyMobileAction("w_1", { kind: "show", paneId: ids.p1 });
    await layout.applyMobileAction("w_1", { kind: "show", paneId: ids.p2 });
    changed.length = 0;
    await removePane(ids.p2);
    expect(await layout.getMobileView("w_1")).toEqual({ history: [ids.p1], index: 0 });
    expect(changed).toContain("w_1");
  });

  test("drops the dock's panes from every view after a dock reset", async () => {
    const { layout, dock, changed, ids } = await setup();
    await layout.applyMobileAction("w_1", { kind: "show", paneId: ids.p1 });
    await layout.applyMobileAction("w_1", { kind: "show", paneId: ids.dock });
    changed.length = 0;
    await dock.reset([{ side: "bottom", panes: [{ type: "alpha" }] }], async () => {});
    expect(await layout.getMobileView("w_1")).toEqual({ history: [ids.p1], index: 0 });
    expect(changed).toContain("w_1");
  });

  test("drops a pane from the view it moved away from, and keeps it in the one it moved to", async () => {
    const { layout, movePane, changed, ids } = await setup();
    await layout.applyMobileAction("w_1", { kind: "show", paneId: ids.p1 });
    await layout.applyMobileAction("w_1", { kind: "show", paneId: ids.p2 });
    await layout.applyMobileAction("w_2", { kind: "show", paneId: ids.p3 });
    changed.length = 0;
    await movePane(ids.p1, { surfaceId: "w_2" });
    expect((await layout.getMobileView("w_1")).history).toEqual([ids.p2]);
    expect((await layout.getMobileView("w_2")).history).toEqual([ids.p3]);
    expect(changed).toContain("w_1");
  });

  test("keeps a pane that moved into the dock in every view", async () => {
    const { layout, movePane, ids } = await setup();
    await layout.applyMobileAction("w_1", { kind: "show", paneId: ids.p1 });
    await movePane(ids.p1, { surfaceId: dockSurfaceId("left") });
    expect((await layout.getMobileView("w_1")).history).toEqual([ids.p1]);
  });

  test("drops a closed dock pane from every workspace's view", async () => {
    const { layout, changed, ids, removePane } = await setup();
    await layout.applyMobileAction("w_1", { kind: "show", paneId: ids.dock });
    await layout.applyMobileAction("w_2", { kind: "show", paneId: ids.dock });
    changed.length = 0;
    await removePane(ids.dock);
    expect((await layout.getMobileView("w_1")).history).toEqual([]);
    expect((await layout.getMobileView("w_2")).history).toEqual([]);
    expect(changed).toContain("w_1");
    expect(changed).toContain("w_2");
  });
});
