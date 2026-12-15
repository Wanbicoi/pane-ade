import { randomUUID } from "node:crypto";
import { readFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { defineServerPane, method, type PaneHostContext, z } from "@pane-ade/sdk/server";
import type { Kysely } from "kysely";
import type { Todo } from "../shared/index.ts";
import { createParams, moveParams, removeParams, updateParams } from "../shared/methods.ts";

// What an earlier version wrote to `todos.json`.
const storedTodos = z.array(
  z.object({ id: z.string(), title: z.string(), completedAt: z.string().nullable() }),
);

// The pane's own tables. The host opens `<dataDir>/pane.db` and runs the migrations below
// once each, in key order, so a step added later runs on the next start.
interface TodoSchema {
  todo: { id: string; title: string; completed_at: string | null; position: number };
}

const migrations = {
  "0001_todo": {
    async up(db: Kysely<TodoSchema>): Promise<void> {
      await db.schema
        .createTable("todo")
        .addColumn("id", "text", (col) => col.primaryKey())
        .addColumn("title", "text", (col) => col.notNull())
        .addColumn("completed_at", "text")
        // A list order that survives a restart; `move` renumbers it.
        .addColumn("position", "integer", (col) => col.notNull())
        .execute();
    },
  },
};

type TodoDatabase = Kysely<TodoSchema>;

async function list(db: TodoDatabase): Promise<readonly Todo[]> {
  const rows = await db.selectFrom("todo").selectAll().orderBy("position").execute();
  return rows.map((row) => ({ id: row.id, title: row.title, completedAt: row.completed_at }));
}

async function find(db: TodoDatabase, id: string): Promise<Todo> {
  const row = await db.selectFrom("todo").selectAll().where("id", "=", id).executeTakeFirst();
  if (row === undefined) throw new Error(`No todo ${id}`);
  return { id: row.id, title: row.title, completedAt: row.completed_at };
}

// An earlier version kept the list in `todos.json`. The first open copies it into the table
// and renames the file, so the import runs once and the old file stays as a backup.
async function importJson(db: TodoDatabase, dataDir: string): Promise<void> {
  const file = join(dataDir, "todos.json");
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return;
    throw error;
  }
  const parsed = storedTodos.safeParse(JSON.parse(text));
  if (!parsed.success) {
    throw new Error(`${file} must hold a JSON array of todos: ${z.prettifyError(parsed.error)}`);
  }
  const rows = parsed.data.map((entry, position) => ({
    id: entry.id,
    title: entry.title,
    completed_at: entry.completedAt,
    position,
  }));
  await db.transaction().execute(async (trx) => {
    for (const row of rows)
      await trx
        .insertInto("todo")
        .values(row)
        .onConflict((oc) => oc.doNothing())
        .execute();
  });
  await rename(file, `${file}.imported`);
}

// One handle per child process: the host runs the migrations on the first call.
let opened: Promise<TodoDatabase> | undefined;
function database(ctx: PaneHostContext): Promise<TodoDatabase> {
  opened ??= ctx.openDatabase<TodoSchema>(migrations).then(async (db) => {
    await importJson(db, ctx.dataDir);
    return db;
  });
  return opened;
}

export default defineServerPane({
  methods: {
    // Read
    list: async (_params, ctx) => list(await database(ctx)),

    // Create
    create: method(createParams, async ({ title }, ctx) => {
      const db = await database(ctx);
      const todo: Todo = { id: randomUUID(), title, completedAt: null };
      await db.transaction().execute(async (trx) => {
        const last = await trx
          .selectFrom("todo")
          .select((eb) => eb.fn.max("position").as("position"))
          .executeTakeFirst();
        await trx
          .insertInto("todo")
          .values({
            id: todo.id,
            title,
            completed_at: null,
            position: (last?.position ?? -1) + 1,
          })
          .execute();
      });
      ctx.publish("todo.changed", {});
      return todo;
    }),

    // Update: a new title, finished or reopened (`done`), or both.
    update: method(updateParams, async ({ id, title, done }, ctx) => {
      const db = await database(ctx);
      const current = await find(db, id);
      // Completing stamps the date once; reopening clears it; no change keeps it.
      const completedAt =
        done === undefined
          ? current.completedAt
          : done
            ? (current.completedAt ?? new Date().toISOString())
            : null;
      const next: Todo = { id, title: title ?? current.title, completedAt };
      await db
        .updateTable("todo")
        .set({ title: next.title, completed_at: next.completedAt })
        .where("id", "=", id)
        .execute();
      ctx.publish("todo.changed", {});
      return next;
    }),

    // Reorder: put `id` before `beforeId`, or last when `beforeId` is null.
    move: method(moveParams, async ({ id, beforeId }, ctx) => {
      const db = await database(ctx);
      await db.transaction().execute(async (trx) => {
        const todos = await list(trx);
        const moving = todos.find((item) => item.id === id);
        if (moving === undefined) throw new Error(`No todo ${id}`);
        const rest = todos.filter((item) => item.id !== id);
        const at = beforeId === null ? rest.length : rest.findIndex((item) => item.id === beforeId);
        if (at < 0) throw new Error(`No todo ${beforeId}`);
        const order = [...rest.slice(0, at), moving, ...rest.slice(at)];
        for (const [position, item] of order.entries()) {
          await trx.updateTable("todo").set({ position }).where("id", "=", item.id).execute();
        }
      });
      ctx.publish("todo.changed", {});
      return true;
    }),

    // Delete
    remove: method(removeParams, async ({ id }, ctx) => {
      await (await database(ctx)).deleteFrom("todo").where("id", "=", id).execute();
      ctx.publish("todo.changed", {});
      return true;
    }),
  },
});
