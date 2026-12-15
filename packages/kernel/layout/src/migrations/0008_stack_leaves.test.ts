import { describe, expect, test } from "bun:test";
import { openLegacyDatabase } from "../test-support.ts";
import { Migration0008 } from "./0008_stack_leaves.ts";

async function setup(roots: Record<string, unknown>) {
  const db = openLegacyDatabase();
  await db.schema
    .createTable("layout")
    .addColumn("workspace_id", "text", (col) => col.primaryKey())
    .addColumn("root", "text", (col) => col.notNull())
    .execute();
  for (const [workspaceId, root] of Object.entries(roots)) {
    await db
      .insertInto("layout")
      .values({ workspace_id: workspaceId, root: JSON.stringify(root) })
      .execute();
  }
  return db;
}

async function rootOf(db: Awaited<ReturnType<typeof setup>>, workspaceId: string) {
  const row = await db
    .selectFrom("layout")
    .select("root")
    .where("workspace_id", "=", workspaceId)
    .executeTakeFirstOrThrow();
  return JSON.parse(row.root);
}

const stack = (id: string) => ({ type: "stack", paneIds: [id], active: id });

describe("0008 stack leaves migration", () => {
  test("wraps every pane leaf in a one-tab stack and keeps the split shape", async () => {
    const db = await setup({
      w_1: {
        type: "split",
        dir: "horizontal",
        children: [
          { type: "pane", paneId: "a" },
          {
            type: "split",
            dir: "vertical",
            children: [
              { type: "pane", paneId: "b" },
              { type: "pane", paneId: "c" },
            ],
          },
        ],
      },
      w_2: { type: "pane", paneId: "solo" },
    });
    await Migration0008.up(db);
    expect(await rootOf(db, "w_1")).toEqual({
      type: "split",
      dir: "horizontal",
      children: [
        stack("a"),
        { type: "split", dir: "vertical", children: [stack("b"), stack("c")] },
      ],
    });
    expect(await rootOf(db, "w_2")).toEqual(stack("solo"));
    await db.destroy();
  });

  test("leaves an already migrated layout untouched", async () => {
    const migrated = {
      type: "split",
      dir: "vertical",
      children: [{ type: "stack", paneIds: ["a", "b"], active: "b" }, stack("c")],
    };
    const db = await setup({ w_1: migrated });
    await Migration0008.up(db);
    expect(await rootOf(db, "w_1")).toEqual(migrated);
    await db.destroy();
  });

  test("running it twice changes nothing more", async () => {
    const db = await setup({ w_1: { type: "pane", paneId: "a" } });
    await Migration0008.up(db);
    await Migration0008.up(db);
    expect(await rootOf(db, "w_1")).toEqual(stack("a"));
    await db.destroy();
  });
});
