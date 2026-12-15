import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bunCommandRunner } from "@pane-ade/sdk/server";
import { captureLog, until } from "../test-support.ts";
import { PaneSupervisor } from "./pane-supervisor.ts";

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function crashingChild(): string {
  const dir = mkdtempSync(join(tmpdir(), "pane-ade-supervisor-"));
  dirs.push(dir);
  const entry = join(dir, "crashy.ts");
  writeFileSync(
    entry,
    [
      `process.stdout.write(JSON.stringify({ jsonrpc: "2.0", method: "pane.ready", params: { provides: [] } }) + "\\n");`,
      "setImmediate(() => process.exit(1));",
      "",
    ].join("\n"),
  );
  return entry;
}

function restarts(logged: ReturnType<typeof captureLog>): number {
  return logged.entries().filter((entry) => entry.message.includes("restarting in 100ms")).length;
}

describe("supervisor crash window", () => {
  test("a crash outside the injected clock's window does not exhaust the restarts", async () => {
    const entry = crashingChild();
    const logged = captureLog();
    let now = 0;
    const supervisor = new PaneSupervisor({
      id: "crashy",
      self: [process.execPath, entry],
      serverEntry: entry,
      dataDir: entry,
      cwd: join(entry, ".."),
      bridge: async () => ({
        listWorkspaces: async () => [],
        resolveInWorkspace: async (_id, relative) => relative,
        systemDatabasePath: async () => ":memory:",
      }),
      maxRestarts: 1,
      windowMs: 1000,
      backoffMs: 100,
      now: () => now,
      timer: {
        set(callback) {
          queueMicrotask(callback);
          return 0 as unknown as ReturnType<typeof setTimeout>;
        },
        clear() {},
      },
      env: process.env,
      runner: bunCommandRunner,
    });
    try {
      supervisor.start();
      await supervisor.ready();
      await until(() => restarts(logged) >= 1, "the first crash");
      // NOTE: Past the window: the first crash is forgotten, so this one is not a repeat.
      now = 5000;
      await until(() => restarts(logged) >= 2, "the second crash");
      expect(logged.entries().some((entry) => entry.message.includes("giving up"))).toBe(false);
    } finally {
      await supervisor.dispose();
    }
  }, 15_000);
});
