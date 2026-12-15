import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bunCommandRunner } from "@pane-ade/sdk/server";
import { z } from "zod";
import { loadUserPanes, type UserPaneHost } from "./load.ts";
import { captureLog } from "./test-support.ts";

const EXAMPLE = join(import.meta.dir, "../../../../docs/examples/user-panes/todo");

const todoSchema = z.object({
  id: z.string(),
  title: z.string(),
  completedAt: z.string().nullable(),
});
const todosSchema = z.array(todoSchema);

let configDir: string;
let host: UserPaneHost | undefined;

function prepare() {
  configDir = mkdtempSync(join(tmpdir(), "pane-ade-todo-"));
  cpSync(EXAMPLE, join(configDir, "user-panes", "todo"), { recursive: true });
}

beforeEach(prepare);

afterEach(async () => {
  await host?.dispose();
  host = undefined;
  rmSync(configDir, { recursive: true, force: true });
});

async function load() {
  const logged = captureLog();
  host = await loadUserPanes({
    configDir,
    builtinIds: [],
    selection: { slots: {}, disabled: [] },
    safeMode: false,
    now: Date.now,
    env: process.env,
    runner: bunCommandRunner,
    bridge: async () => ({
      listWorkspaces: async () => [],
      resolveInWorkspace: async (_id, path) => path,
      systemDatabasePath: async () => ":memory:",
    }),
  });
  const pane = host.pane("todo");
  if (!pane?.server) throw new Error("the todo pane did not load");
  const { server } = pane;
  return {
    logged,
    pane,
    server,
    list: async () => todosSchema.parse(await server.call("list", {})),
    create: async (title: string) => todoSchema.parse(await server.call("create", { title })),
  };
}

/**
 * The message of a rejected call. On Windows, Bun 1.4.4 never settles `expect(call).rejects` for a
 * call made right after another reply, though the child answered (see `native-windows.md`); the
 * plain `await` settles. Gone when `expect(call).rejects` passes here on Windows.
 */
async function rejection(call: Promise<unknown>): Promise<string> {
  try {
    await call;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "the call did not fail";
}

describe("the todo example pane", () => {
  // Loading starts a child process and bundles the client, so the tests that
  // only go through the API share one load and start from an emptied list.
  let sharedLoad: Awaited<ReturnType<typeof load>>;
  let sharedHost: UserPaneHost | undefined;
  let sharedDir: string;
  async function shared() {
    return sharedLoad;
  }
  beforeAll(async () => {
    prepare();
    sharedLoad = await load();
    sharedHost = host;
    sharedDir = configDir;
    host = undefined;
  }, 60_000);
  afterAll(async () => {
    await sharedHost?.dispose();
    rmSync(sharedDir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    for (const todo of await sharedLoad.list()) {
      await sharedLoad.server.call("remove", { id: todo.id });
    }
  });

  test("loads with no error logged, adds its pane type and commands, and bundles its client", async () => {
    const { logged, pane } = await shared();
    expect(logged.entries().filter((entry) => entry.level === "error")).toEqual([]);
    expect(pane.descriptor.slot).toBeNull();
    expect(Object.keys(pane.manifest.panes ?? {})).toEqual(["todo"]);
    expect((pane.manifest.commands ?? []).map((command) => command.id)).toEqual([
      "pane.newTodo",
      "todo.add",
    ]);
    expect((await pane.clientCode())?.ok).toBe(true);
  });

  test("answers a call that carries no params at all", async () => {
    const { server } = await shared();
    expect(todosSchema.parse(await server.call("list", undefined))).toEqual([]);
  });

  test("starts with an empty list", async () => {
    const { list } = await shared();
    expect(await list()).toEqual([]);
  });

  test("imports the list an earlier version kept in todos.json, once", async () => {
    const dataDir = join(configDir, "data", "todo");
    mkdirSync(dataDir, { recursive: true });
    const old = [
      { id: "a", title: "first", completedAt: null },
      { id: "b", title: "second", completedAt: "2026-01-01T00:00:00.000Z" },
    ];
    writeFileSync(join(dataDir, "todos.json"), JSON.stringify(old));
    const { list } = await load();
    expect(await list()).toEqual(old);
    expect(existsSync(join(dataDir, "todos.json"))).toBe(false);
    expect(existsSync(join(dataDir, "todos.json.imported"))).toBe(true);
  });

  test("creates a todo with a trimmed title, not done", async () => {
    const { create, list } = await shared();
    const created = await create("  buy milk ");
    expect(created).toMatchObject({ title: "buy milk", completedAt: null });
    expect(await list()).toEqual([created]);
  });

  test("stamps a completed date when a todo is done", async () => {
    const { server, create, list } = await shared();
    const created = await create("a");
    await server.call("update", { id: created.id, done: true });
    const [todo] = await list();
    expect(Number.isNaN(Date.parse(todo?.completedAt ?? ""))).toBe(false);
  });

  test("keeps the first completed date when done is sent again", async () => {
    const { server, create, list } = await shared();
    const created = await create("a");
    await server.call("update", { id: created.id, done: true });
    const [first] = await list();
    await server.call("update", { id: created.id, done: true });
    expect((await list())[0]?.completedAt).toBe(first?.completedAt);
  });

  test("clears the completed date when a todo is reopened", async () => {
    const { server, create, list } = await shared();
    const created = await create("a");
    await server.call("update", { id: created.id, done: true });
    await server.call("update", { id: created.id, done: false });
    expect(await list()).toEqual([{ ...created, completedAt: null }]);
  });

  test("updates the title", async () => {
    const { server, create, list } = await shared();
    const created = await create("a");
    await server.call("update", { id: created.id, title: "b" });
    expect(await list()).toEqual([{ ...created, title: "b" }]);
  });

  test("moves a todo before another", async () => {
    const { server, create, list } = await shared();
    const a = await create("a");
    await create("b");
    const c = await create("c");
    await server.call("move", { id: c.id, beforeId: a.id });
    expect((await list()).map((todo) => todo.title)).toEqual(["c", "a", "b"]);
  });

  test("moves a todo to the end", async () => {
    const { server, create, list } = await shared();
    const a = await create("a");
    await create("b");
    await server.call("move", { id: a.id, beforeId: null });
    expect((await list()).map((todo) => todo.title)).toEqual(["b", "a"]);
  });

  test("refuses to move before an unknown todo", async () => {
    const { server, create } = await shared();
    const a = await create("a");
    expect(await rejection(server.call("move", { id: a.id, beforeId: "nope" }))).toContain(
      "No todo nope",
    );
  });

  test("deletes a todo", async () => {
    const { server, create, list } = await shared();
    const created = await create("a");
    await server.call("remove", { id: created.id });
    expect(await list()).toEqual([]);
  });

  test("refuses an empty title", async () => {
    const { server } = await shared();
    expect(await rejection(server.call("create", { title: "   " }))).toContain("needs a title");
  });

  test("refuses a title that is not a string, naming it", async () => {
    const { server } = await shared();
    // The error is zod's issue list: it names the field (`title`) and what was wrong with it.
    expect(await rejection(server.call("create", { title: 7 }))).toMatch(
      /title[\s\S]*expected string, received number/,
    );
  });

  test("refuses an unknown id", async () => {
    const { server } = await shared();
    expect(await rejection(server.call("update", { id: "nope", done: true }))).toContain(
      "No todo nope",
    );
  });

  test("pushes todo.changed after every write", async () => {
    const { server, create } = await load();
    const seen: string[] = [];
    const threeWrites = new Promise<void>((resolve) => {
      server.onPublish((method) => {
        seen.push(method);
        if (seen.length === 3) resolve();
      });
    });
    const created = await create("a");
    await server.call("update", { id: created.id, done: true });
    await server.call("remove", { id: created.id });
    await threeWrites;
    expect(seen).toEqual(["todo.changed", "todo.changed", "todo.changed"]);
  });

  test("keeps the list when the pane restarts", async () => {
    const first = await load();
    await first.create("stays");
    await host?.dispose();
    const second = await load();
    expect((await second.list()).map((todo) => todo.title)).toEqual(["stays"]);
  });
});
