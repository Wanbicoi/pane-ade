import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  type FSWatcher,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bunCommandRunner } from "@pane-ade/sdk/server";
import { loadUserPanes, type UserPaneHost } from "./load.ts";
import { scaffoldPane } from "./scaffold.ts";
import { captureLog, until } from "./test-support.ts";
import { reloadUserPane, watchPanes } from "./watch.ts";

type WatchDeps = NonNullable<Parameters<typeof watchPanes>[2]>;

interface FakeWatcher {
  dir: string;
  listener: (event: string, filename: string | null) => void;
  closed: boolean;
}

function fakeFs() {
  const watchers: FakeWatcher[] = [];
  let scheduled: (() => void) | null = null;
  const deps: WatchDeps = {
    watch: (dir, _options, listener) => {
      const watcher = { dir, listener, closed: false };
      watchers.push(watcher);
      return {
        close: () => {
          watcher.closed = true;
        },
        on: () => undefined,
      } as unknown as FSWatcher;
    },
    setTimer: (callback) => {
      scheduled = callback;
      return 0 as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer: () => {
      scheduled = null;
    },
  };
  return {
    deps,
    /** `fs.watch` names a file with the separators of the OS, so `a/b` is a backslash path on Windows. */
    fire(dir: string, filename: string): void {
      for (const watcher of watchers) {
        if (!watcher.closed && watcher.dir === dir) {
          watcher.listener("change", join(...filename.split("/")));
        }
      }
    },
    runTimer(): void {
      const callback = scheduled;
      scheduled = null;
      callback?.();
    },
    get hasTimer(): boolean {
      return scheduled !== null;
    },
  };
}

let configDir: string;
let host: UserPaneHost | null = null;
let stop: (() => void) | null = null;

beforeEach(() => {
  configDir = mkdtempSync(join(tmpdir(), "pane-ade-watch-"));
});

afterEach(async () => {
  stop?.();
  stop = null;
  await host?.dispose();
  host = null;
  rmSync(configDir, { recursive: true, force: true });
});

const serverSource = (value: string) => `import { defineServerPane } from "@pane-ade/sdk/server";
export default defineServerPane({ methods: { value: () => ${JSON.stringify(value)} } });
`;

async function start(prepare?: (dir: string) => void) {
  scaffoldPane({ configDir, id: "notes" });
  const dir = join(configDir, "user-panes/notes");
  writeFileSync(join(dir, "src/server/index.ts"), serverSource("one"));
  prepare?.(dir);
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
      resolveInWorkspace: async (_id, p) => p,
      systemDatabasePath: async () => ":memory:",
    }),
  });
  const changed: string[] = [];
  const fs = fakeFs();
  stop = watchPanes(host, (id) => changed.push(id), fs.deps);
  return { dir, logged, changed, fs, server: host.pane("notes")?.server };
}

describe("watchPanes", () => {
  test("reloadUserPane reloads on demand: restarts the child, logs, notifies and returns no problems", async () => {
    const { dir, changed, logged, server } = await start();
    expect(await server?.call("value", null)).toBe("one");
    writeFileSync(join(dir, "src/server/index.ts"), serverSource("two"));
    const pane = host?.pane("notes");
    if (!pane) throw new Error("the pane did not load");
    expect(await reloadUserPane(pane, (id) => changed.push(id))).toEqual([]);
    expect(await server?.call("value", null)).toBe("two");
    expect(changed).toEqual(["notes"]);
    expect(logged.entries().some((entry) => entry.message === "reloaded")).toBe(true);
  });

  test("reloadUserPane returns a broken edit's problems and still notifies", async () => {
    const { dir, changed, logged } = await start();
    writeFileSync(join(dir, "src/server/index.ts"), "export default {{");
    const pane = host?.pane("notes");
    if (!pane) throw new Error("the pane did not load");
    const problems = await reloadUserPane(pane, (id) => changed.push(id));
    expect(problems.length).toBeGreaterThan(0);
    expect(changed).toEqual(["notes"]);
    expect(logged.entries().some((entry) => entry.message.startsWith("reload: "))).toBe(true);
  });

  test("a server edit restarts the child and notifies", async () => {
    const { dir, changed, fs, server } = await start();
    expect(await server?.call("value", null)).toBe("one");
    writeFileSync(join(dir, "src/server/index.ts"), serverSource("two"));
    fs.fire(dir, "src/server/index.ts");
    fs.runTimer();
    await until(() => changed.length > 0, "the pane to reload");
    expect(await server?.call("value", null)).toBe("two");
    expect(changed).toEqual(["notes"]);
  });

  test("a config file edit pushes the section without restarting or reloading the pane", async () => {
    const { dir, changed, logged, fs, server } = await start((paneDir) => {
      writeFileSync(
        join(paneDir, "src/shared/index.ts"),
        `${readFileSync(join(paneDir, "src/shared/index.ts"), "utf8")}
export const config = { safeParse: (raw: unknown) => ({ success: true, data: raw }) };
`,
      );
      writeFileSync(
        join(paneDir, "src/server/index.ts"),
        serverSource("one").replace('() => "one"', "(_p, ctx) => ctx.config() ?? null"),
      );
      writeFileSync(join(paneDir, "pane-ade.json"), JSON.stringify({ label: "one" }));
    });
    expect(await server?.call("value", null)).toEqual({ label: "one" });
    writeFileSync(join(dir, "pane-ade.json"), JSON.stringify({ label: "two" }));
    fs.fire(dir, "pane-ade.json");
    fs.runTimer();
    await until(
      () => logged.entries().some((entry) => entry.message === "config reloaded"),
      "the config to reload",
    );
    expect(await server?.call("value", null)).toEqual({ label: "two" });
    expect(changed).toEqual([]);

    writeFileSync(join(dir, "pane-ade.json"), "{ nope");
    fs.fire(dir, "pane-ade.json");
    fs.runTimer();
    await until(
      () => logged.entries().some((entry) => entry.message.startsWith("config: ")),
      "the bad config to be reported",
    );
    expect(await server?.call("value", null)).toEqual({ label: "two" });
  });

  test("an edit to the local config file pushes the merged section without a restart", async () => {
    const { dir, changed, logged, fs, server } = await start((paneDir) => {
      writeFileSync(
        join(paneDir, "src/shared/index.ts"),
        `${readFileSync(join(paneDir, "src/shared/index.ts"), "utf8")}
export const config = { safeParse: (raw: unknown) => ({ success: true, data: raw }) };
`,
      );
      writeFileSync(
        join(paneDir, "src/server/index.ts"),
        serverSource("one").replace('() => "one"', "(_p, ctx) => ctx.config() ?? null"),
      );
      writeFileSync(join(paneDir, "pane-ade.json"), JSON.stringify({ label: "one", size: 1 }));
    });
    expect(await server?.call("value", null)).toEqual({ label: "one", size: 1 });
    writeFileSync(join(dir, "pane-ade.local.json"), JSON.stringify({ label: "mine" }));
    fs.fire(dir, "pane-ade.local.json");
    fs.runTimer();
    await until(
      () => logged.entries().some((entry) => entry.message === "config reloaded"),
      "the local config to reload",
    );
    expect(await server?.call("value", null)).toEqual({ label: "mine", size: 1 });
    expect(changed).toEqual([]);
  });

  test("a client edit rebuilds the bundle", async () => {
    const { dir, changed, logged, fs } = await start();
    const entry = join(dir, "src/client/index.tsx");
    writeFileSync(entry, `${readFileSync(entry, "utf8")}\nexport const edited = "marker-xyz";\n`);
    fs.fire(dir, "src/client/index.tsx");
    fs.runTimer();
    await until(() => changed.length > 0, "the pane to reload");
    const built = await host?.pane("notes")?.clientCode();
    expect(built?.ok && built.code).toContain("marker-xyz");
    expect(logged.entries().some((entry) => entry.message === "reloaded")).toBe(true);
  });

  test("a broken server edit is reported, then a fix recovers it", async () => {
    const { dir, changed, logged, fs, server } = await start();
    writeFileSync(join(dir, "src/server/index.ts"), "export default {{{ not valid");
    fs.fire(dir, "src/server/index.ts");
    fs.runTimer();
    await until(() => changed.length === 1, "the pane to reload");
    expect(
      logged.entries().some((entry) => entry.message.includes("server failed to restart")),
    ).toBe(true);
    expect(server?.status()).toBe("failed");

    writeFileSync(join(dir, "src/server/index.ts"), serverSource("fixed"));
    fs.fire(dir, "src/server/index.ts");
    fs.runTimer();
    await until(() => changed.length === 2, "the pane to reload");
    expect(server?.status()).toBe("running");
    expect(await server?.call("value", null)).toBe("fixed");
  });

  test("a broken client edit is reported and the server keeps its last good process", async () => {
    const { dir, changed, logged, fs, server } = await start();
    writeFileSync(join(dir, "src/client/index.tsx"), `import "./nope.ts";`);
    fs.fire(dir, "src/client/index.tsx");
    fs.runTimer();
    await until(() => changed.length > 0, "the pane to reload");
    expect(logged.entries().some((entry) => entry.message.includes("client build failed"))).toBe(
      true,
    );
    expect(await server?.call("value", null)).toBe("one");
  });

  test("changes to the shared port ask for a restart", async () => {
    const { dir, logged, changed, fs } = await start();
    const shared = join(dir, "src/shared/index.ts");
    writeFileSync(shared, `${readFileSync(shared, "utf8")}\n// touched\n`);
    fs.fire(dir, "src/shared/index.ts");
    fs.runTimer();
    await until(() => changed.length > 0, "the pane to reload");
    expect(
      logged.entries().some((entry) => entry.message.includes("restart pane-ade to apply")),
    ).toBe(true);
  });

  test("a theme css edit is left to the live custom-css path", async () => {
    const { dir, changed, fs } = await start();
    writeFileSync(join(dir, "notes.css"), "/* edited */\n");
    fs.fire(dir, "notes.css");
    expect(fs.hasTimer).toBe(false);
    expect(changed).toEqual([]);
  });

  test("a css file the pane does not declare as a theme still reloads", async () => {
    const { dir, changed, fs } = await start();
    writeFileSync(join(dir, "src/client/extra.css"), "/* bundled */\n");
    fs.fire(dir, "src/client/extra.css");
    expect(fs.hasTimer).toBe(true);
    fs.runTimer();
    await until(() => changed.length > 0, "the pane to reload");
    expect(changed).toEqual(["notes"]);
  });

  test("writes to data/ and node_modules/ do not trigger a reload", async () => {
    const { dir, changed, fs } = await start();
    mkdirSync(join(dir, "data"), { recursive: true });
    mkdirSync(join(dir, "node_modules/x"), { recursive: true });
    writeFileSync(join(dir, "data/db.sqlite"), "x");
    writeFileSync(join(dir, "node_modules/x/index.js"), "x");
    fs.fire(dir, "data/db.sqlite");
    fs.fire(dir, "node_modules/x/index.js");
    expect(fs.hasTimer).toBe(false);
    expect(changed).toEqual([]);
  });
});
