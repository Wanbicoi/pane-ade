import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate, openPaneDatabase } from "@pane-ade/db";
import type { z } from "@pane-ade/sdk/server";
import { methods as schemas } from "../shared/methods.ts";
import pane from "./index.ts";

// Drives the real methods against a real SQLite file; only `ctx` is faked.
function fakeCtx() {
  const dir = mkdtempSync(join(tmpdir(), "inbox-"));
  const pushes: string[] = [];
  return {
    pushes,
    ctx: {
      id: "inbox",
      dataDir: dir,
      publish: (name: string) => pushes.push(name),
      openDatabase: async (migrations: never) => {
        const db = openPaneDatabase<unknown>(join(dir, "pane.db"));
        await migrate(db, migrations);
        return db;
      },
    } as never,
  };
}
type Name = keyof typeof schemas;
type Handler = (params: unknown, ctx: never) => Promise<unknown>;
const handlers = (pane as unknown as { methods: Record<string, Handler> }).methods;

/** Runs one server method and reads its answer through the method's own result schema. */
async function call<N extends Name>(
  name: N,
  params: unknown,
  ctx: never,
): Promise<z.infer<(typeof schemas)[N]["result"]>> {
  const run = handlers[name];
  if (run === undefined) throw new Error(`No method ${name}`);
  return schemas[name].result.parse(await run(params, ctx)) as z.infer<
    (typeof schemas)[N]["result"]
  >;
}

test("entries sort newest first, tags multi-select, empty tags report zero, report is consistent", async () => {
  const { ctx, pushes } = fakeCtx();
  const work = await call("createTag", { name: "Work" }, ctx);
  const again = await call("createTag", { name: "work" }, ctx);
  expect(again.id).toBe(work.id); // case-insensitive: one tag
  const idea = await call("createTag", { name: "idea" }, ctx);
  await call("createTag", { name: "empty" }, ctx); // created with no entry

  const a = await call("createEntry", { body: "# first", tagIds: [work.id, idea.id] }, ctx);
  await new Promise((r) => setTimeout(r, 5));
  const b = await call("createEntry", { body: "second", tagIds: [work.id] }, ctx);
  await new Promise((r) => setTimeout(r, 5));
  await call("createEntry", { body: "third, untagged", tagIds: [] }, ctx);

  const list = await call("listEntries", undefined, ctx);
  expect(list.map((e) => e.body)).toEqual(["third, untagged", "second", "# first"]);
  expect(list[2]?.tagIds.sort()).toEqual([work.id, idea.id].sort());

  const report = await call("tagReport", undefined, ctx);
  expect(report.totalEntries).toBe(3);
  expect(report.untaggedEntries).toBe(1);
  const byName = Object.fromEntries(report.tags.map((t) => [t.name, t]));
  expect(byName.Work?.entries).toBe(2);
  expect(byName.Work?.lastUsedAt).toBe(b.createdAt);
  expect(byName.idea?.entries).toBe(1);
  expect(byName.empty?.entries).toBe(0);
  expect(byName.empty?.lastUsedAt).toBeNull();

  await call("updateEntry", { id: a.id, body: "# first edited", tagIds: [idea.id] }, ctx);
  const after = await call("tagReport", undefined, ctx);
  expect(after.tags.find((t) => t.name === "Work")?.entries).toBe(1);

  await call("removeEntry", { id: b.id }, ctx);
  expect((await call("listEntries", undefined, ctx)).length).toBe(2);
  await expect(call("createEntry", { body: "x", tagIds: ["nope"] }, ctx)).rejects.toThrow();
  expect((await call("listEntries", undefined, ctx)).length).toBe(2); // rolled back
  expect(pushes.length).toBeGreaterThan(0);
});

test("archive, delete and undo keep the entry whole", async () => {
  const { ctx } = fakeCtx();
  const tag = await call("createTag", { name: "keep" }, ctx);
  const entry = await call("createEntry", { body: "to remove", tagIds: [tag.id] }, ctx);
  expect(entry.archivedAt).toBeNull();

  const archived = await call("archiveEntry", { id: entry.id, archived: true }, ctx);
  expect(archived.archivedAt).not.toBeNull();
  expect(
    (await call("archiveEntry", { id: entry.id, archived: false }, ctx)).archivedAt,
  ).toBeNull();
  await call("archiveEntry", { id: entry.id, archived: true }, ctx);

  const removed = await call("removeEntry", { id: entry.id }, ctx);
  expect(removed.body).toBe("to remove");
  // The server keeps one database handle per process, so this test shares the first one.
  const ids = (await call("listEntries", undefined, ctx)).map((e) => e.id);
  expect(ids).not.toContain(entry.id);

  const back = await call("restoreEntry", removed, ctx);
  expect(back).toEqual(removed); // same id, dates, archive state and tags
  const kept = (await call("tagReport", undefined, ctx)).tags.find((t) => t.id === tag.id);
  expect(kept?.entries).toBe(1);
});
