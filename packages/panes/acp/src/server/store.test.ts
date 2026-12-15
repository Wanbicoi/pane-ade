import { afterEach, expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSessionStore } from "./store.ts";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(
    dirs.splice(0).map(async (dir) => {
      await chmod(dir, 0o700).catch(() => undefined);
      await rm(dir, { recursive: true, force: true });
    }),
  );
});

async function dir(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "pane-ade-acp-store-"));
  dirs.push(path);
  return path;
}

const quiet = (): void => undefined;

async function file(): Promise<string> {
  return join(await dir(), "nested", "sessions.json");
}

const on = (host: string, sessionId: string) => ({ sessionId, host });

test("a stored session and its host survive a new store over the same file", async () => {
  const path = await file();
  await createSessionStore(path, quiet).set("p1", on("troy", "s1"));
  expect(await createSessionStore(path, quiet).get("p1")).toEqual(on("troy", "s1"));
});

test("saving two panes at once keeps both", async () => {
  const store = createSessionStore(await file(), quiet);
  await Promise.all([store.set("a", on("local", "1")), store.set("b", on("troy", "2"))]);
  expect([await store.get("a"), await store.get("b")]).toEqual([on("local", "1"), on("troy", "2")]);
});

test("saving a pane again replaces its session and host", async () => {
  const store = createSessionStore(await file(), quiet);
  await store.set("a", on("local", "1"));
  await store.set("a", on("troy", "2"));
  expect(await store.get("a")).toEqual(on("troy", "2"));
});

test("delete forgets one pane and leaves the others", async () => {
  const store = createSessionStore(await file(), quiet);
  await store.set("a", on("local", "1"));
  await store.set("b", on("local", "2"));
  await store.delete("a");
  expect([await store.get("a"), await store.get("b")]).toEqual([undefined, on("local", "2")]);
});

test("a missing file is an empty store", async () => {
  expect(await createSessionStore(await file(), quiet).get("a")).toBeUndefined();
});

test("an entry that is neither an id nor a session with a host is left out", async () => {
  const path = await file();
  await createSessionStore(path, quiet).set("seed", on("local", "x"));
  await writeFile(
    path,
    JSON.stringify({
      noHost: { sessionId: "s" },
      noId: { host: "troy" },
      number: 7,
      bareId: "s-old",
      nothing: null,
      good: on("troy", "s"),
    }),
  );
  const store = createSessionStore(path, quiet);
  expect(await store.get("noHost")).toBeUndefined();
  expect(await store.get("noId")).toBeUndefined();
  expect(await store.get("number")).toBeUndefined();
  expect(await store.get("bareId")).toBeUndefined();
  expect(await store.get("nothing")).toBeUndefined();
  expect(await store.get("good")).toEqual(on("troy", "s"));
});

test("a corrupt file is moved aside and reported, never overwritten", async () => {
  const path = await file();
  const logged: string[] = [];
  const store = createSessionStore(path, (_level, message) => logged.push(message));
  await store.set("a", on("local", "1"));
  await writeFile(path, "{not json");
  expect(await store.get("a")).toBeUndefined();
  expect(await readFile(`${path}.corrupt`, "utf8")).toBe("{not json");
  expect(logged).toHaveLength(1);
  await store.set("b", on("local", "2"));
  expect(await store.get("b")).toEqual(on("local", "2"));
});

// NOTE: Root reads through a mode of 000, so only a non-root run can see the refusal.
test.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
  "a file that cannot be read is an error, not an empty store",
  async () => {
    const path = await file();
    const store = createSessionStore(path, quiet);
    await store.set("a", on("local", "1"));
    await chmod(path, 0o000);
    await expect(store.get("a")).rejects.toThrow();
  },
);
