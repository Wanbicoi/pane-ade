import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadPaneAdeConfig } from "@pane-ade/composition/server";
import { ConfigService } from "@pane-ade/config";
import { addLogSink, type LogEntry } from "@pane-ade/core/logger";
import { sql } from "kysely";
import { createServices, type PaneAdeServices, shutdownServices } from "./services.ts";
import { buildSnapshot } from "./snapshot.ts";
import { removeScratch } from "./test-dir.ts";
import { corruptSurface, markSurfaceUnreadable } from "./test-surfaces.ts";

let dir: string;
let services: PaneAdeServices | null = null;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pane-ade-atomic-"));
});

afterEach(async () => {
  if (services) await shutdownServices(services);
  services = null;
  await removeScratch(dir);
});

async function composed() {
  writeFileSync(join(dir, "config.json"), "{}");
  const config = loadPaneAdeConfig({
    path: join(dir, "config.json"),
    overrides: { database: join(dir, "pane-ade.db") },
  });
  const configService = new ConfigService({ initial: config, reload: { load: () => config } });
  services = await createServices(configService);
  return { app: services.application, services };
}

async function withTerminal(app: PaneAdeServices["application"]) {
  const workspace = await app.addWorkspace(dir);
  await app.createPane({ surfaceId: workspace.id, type: "terminal" });
  return workspace;
}

async function trigger(services: PaneAdeServices, statement: string): Promise<void> {
  await sql.raw(statement).execute(services.db);
}

/**
 * Start `act` so that it reads the pane before it takes its lock, then move the pane to the dock
 * while the lock is still held by the test: the pane changes surface between that read and the lock.
 */
async function raceWithMove(
  services: PaneAdeServices,
  paneId: string,
  from: string,
  act: () => Promise<unknown>,
): Promise<{ outcome: Promise<unknown> }> {
  const original = services.layout.getPane.bind(services.layout);
  let read: () => void = () => {};
  const seen = new Promise<void>((resolve) => {
    read = resolve;
  });
  services.layout.getPane = async (id: string) => {
    const pane = await original(id);
    read();
    return pane;
  };
  let locked: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    locked = resolve;
  });
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const holding = services.operations.run([from, "dock:left"], async (op) => {
    locked();
    await gate;
    await op.transaction((trx) =>
      services.surfaces.movePaneIn(op, trx, paneId, { surfaceId: "dock:left" }),
    );
  });
  await held;
  const outcome = act().then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
  await seen;
  // The edit has read the pane and now waits for the lock the test holds.
  await new Promise((resolve) => setTimeout(resolve, 0));
  release();
  await holding;
  services.layout.getPane = original;
  return { outcome };
}

describe("a pane that changes surface while an edit waits for its lock", () => {
  test("an edit refuses to write under the lock of the surface the pane left", async () => {
    const { app, services } = await composed();
    const workspace = await withTerminal(app);
    const [pane] = await services.layout.listPanes(workspace.id);
    if (!pane) throw new Error("no pane");
    const { outcome } = await raceWithMove(services, pane.id, workspace.id, () =>
      app.splitPane(pane.id, "horizontal"),
    );
    expect(await outcome).toMatchObject({
      error: { message: expect.stringMatching(/changed owner/) },
    });
    expect((await services.layout.getPane(pane.id))?.surfaceId).toBe("dock:left");
    expect((await services.layout.listPanes(workspace.id)).length).toBe(0);
  });

  test("a close refuses to remove a pane under the lock of the surface it left", async () => {
    const { app, services } = await composed();
    const workspace = await withTerminal(app);
    const [pane] = await services.layout.listPanes(workspace.id);
    if (!pane) throw new Error("no pane");
    const { outcome } = await raceWithMove(services, pane.id, workspace.id, () =>
      app.closePane(pane.id, { force: true }),
    );
    expect(await outcome).toMatchObject({
      error: { message: expect.stringMatching(/changed owner/) },
    });
    expect((await services.layout.getPane(pane.id))?.surfaceId).toBe("dock:left");
  });
});

describe("workspace writes are atomic", () => {
  test("a failed workspace remove keeps the workspace, its panes and its layout", async () => {
    const { app, services } = await composed();
    const workspace = await withTerminal(app);
    const panes = await services.layout.listPanes(workspace.id);
    expect(panes.length).toBeGreaterThan(0);
    await trigger(
      services,
      "CREATE TRIGGER fail_settings_update BEFORE UPDATE ON settings BEGIN SELECT RAISE(ABORT, 'injected'); END;",
    );
    await expect(app.removeWorkspace(workspace.id)).rejects.toThrow("injected");
    expect((await services.workspaces.list()).map((entry) => entry.id)).toContain(workspace.id);
    expect(await services.layout.listPanes(workspace.id)).toHaveLength(panes.length);
    expect((await services.surfaces.get(workspace.id))?.root).not.toBeNull();
  });

  test("removing a dock side's surface as a workspace is refused", async () => {
    const { app, services } = await composed();
    await app.addWorkspace(dir);
    await expect(app.removeWorkspace("dock:left")).rejects.toThrow(/workspace not found/);
    const reads = await services.surfaces.readAll();
    expect(reads.filter((read) => read.surface.kind === "dock").length).toBeGreaterThan(0);
  });

  test("removing a workspace deletes its surface and panes with it", async () => {
    const { app, services } = await composed();
    const workspace = await withTerminal(app);
    await app.removeWorkspace(workspace.id);
    expect(await services.layout.listPanes(workspace.id)).toEqual([]);
    expect(await services.surfaces.get(workspace.id)).toBeNull();
  });

  test("a corrupt layout is surfaced in the snapshot instead of omitted silently", async () => {
    const { app, services } = await composed();
    const workspace = await withTerminal(app);
    await corruptSurface(services, workspace.id);
    const snapshot = await buildSnapshot(services);
    expect(snapshot.activeWorkspaceId).toBe(workspace.id);
    // The surface is still sent with no tree (there is none to draw), but the snapshot says why.
    expect(snapshot.surfaces[workspace.id]?.root).toBeNull();
    expect(snapshot.layoutError?.surfaceId).toBe(workspace.id);
    expect(snapshot.layoutError?.message).toContain(workspace.id);
    expect(snapshot.layoutError?.message).toContain("reset the layout");
  });

  test("a tree the upgrade could not convert is an error in the snapshot, not an empty workspace", async () => {
    const { app, services } = await composed();
    const workspace = await withTerminal(app);
    await markSurfaceUnreadable(services, workspace.id, "a stack has no tabs");
    const snapshot = await buildSnapshot(services);
    expect(snapshot.surfaces[workspace.id]?.root).toBeNull();
    expect(snapshot.layoutError?.surfaceId).toBe(workspace.id);
    expect(snapshot.layoutError?.message).toContain("a stack has no tabs");
    expect(snapshot.layoutError?.message).toContain("reset the layout");
    expect(snapshot.panes.filter((pane) => pane.surfaceId === workspace.id)).toHaveLength(1);
    await app.resetSurface(workspace.id);
    const recovered = await buildSnapshot(services);
    expect(recovered.layoutError).toBeUndefined();
    expect(recovered.surfaces[workspace.id]?.root).not.toBeNull();
  });

  test("a snapshot logs an unreadable dock side with its id and the dock reset, and shows no banner", async () => {
    const { app, services } = await composed();
    await withTerminal(app);
    await corruptSurface(services, "dock:left");
    const logged: LogEntry[] = [];
    const off = addLogSink((entry) => logged.push(entry));
    const snapshot = await buildSnapshot(services);
    off();
    expect(snapshot.layoutError).toBeUndefined();
    const error = logged.find(
      (entry) => entry.level === "error" && entry.message.includes("dock:left"),
    );
    expect(error?.message).toContain("reset the dock");
  });

  test("a valid layout carries no layout error", async () => {
    const { app, services } = await composed();
    const workspace = await withTerminal(app);
    const snapshot = await buildSnapshot(services);
    expect(snapshot.surfaces[workspace.id]?.root).not.toBeNull();
    expect(snapshot.layoutError).toBeUndefined();
  });

  test("resetting a corrupt layout clears it, notifies, and the snapshot recovers", async () => {
    const { app, services } = await composed();
    const workspace = await withTerminal(app);
    await corruptSurface(services, workspace.id);
    const changed: string[] = [];
    const off = services.surfaces.onChange((surfaceId) => changed.push(surfaceId));
    try {
      await app.resetSurface(workspace.id);
    } finally {
      off();
    }
    expect(changed).toEqual([workspace.id]);
    const paneId = (await services.layout.listPanes(workspace.id))[0]?.id ?? "";
    expect((await services.surfaces.get(workspace.id))?.root).toEqual({
      type: "stack",
      tabs: [{ pane: paneId }],
      active: paneId,
    });
    const snapshot = await buildSnapshot(services);
    expect(snapshot.layoutError).toBeUndefined();
    expect(snapshot.surfaces[workspace.id]?.root).not.toBeNull();
  });
});
