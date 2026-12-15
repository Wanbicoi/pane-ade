import { describe, expect, test } from "bun:test";
import { BUILTIN_CATALOG } from "@pane-ade/composition";
import { MIGRATIONS } from "@pane-ade/composition/server";
import { PaneAdeError, parsePaneConfigWith } from "@pane-ade/core";
import { migrate, openDatabase } from "@pane-ade/db";
import { KeyedMutex, LayoutService, SurfaceService, WorkspaceOperations } from "@pane-ade/layout";

const parsePaneConfig = (type: string, raw: unknown): unknown =>
  parsePaneConfigWith(BUILTIN_CATALOG.panes, type, raw);

async function setup() {
  const db = openDatabase(":memory:");
  await migrate(db, MIGRATIONS);
  await db
    .insertInto("workspaces")
    .values({ id: "w_1", name: "w_1", path: "/w_1", created_at: 1, updated_at: 1 })
    .execute();
  const operations = new WorkspaceOperations(db, new KeyedMutex());
  const surfaces = new SurfaceService(db, BUILTIN_CATALOG.panes);
  const service = new LayoutService(db, BUILTIN_CATALOG.panes, operations, surfaces);
  return { db, service, surfaces };
}

describe("web pane registration", () => {
  test("creates a docked web pane with a normalized URL", async () => {
    const { db, service, surfaces } = await setup();
    try {
      const created = await service.createPane({
        surfaceId: "w_1",
        type: "web",
        config: { url: "https://example.com/docs" },
      });
      expect(created.type).toBe("web");
      expect(created.surfaceId).toBe("w_1");
      expect(created.config).toEqual({ url: "https://example.com/docs" });
      expect((await surfaces.get("w_1"))?.root).toEqual({
        type: "stack",
        tabs: [{ pane: created.id }],
        active: created.id,
      });
    } finally {
      await db.destroy();
    }
  });

  test("rejects a disallowed URL instead of opening a blank pane", async () => {
    expect(() => parsePaneConfig("web", { url: "javascript:alert(1)" })).toThrow(PaneAdeError);
    expect(() => parsePaneConfig("web", { url: "javascript:alert(1)" })).toThrow(
      /invalid config for pane type "web"/,
    );
    expect(parsePaneConfig("web", {})).toEqual({ url: null });

    const { db, service } = await setup();
    try {
      await expect(
        service.createPane({
          surfaceId: "w_1",
          type: "web",
          config: { url: "javascript:alert(1)" },
        }),
      ).rejects.toThrow(/invalid config for pane type "web"/);
      expect(await service.listPanes("w_1")).toEqual([]);
    } finally {
      await db.destroy();
    }
  });
});
