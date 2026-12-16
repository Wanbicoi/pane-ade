import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import type { PaneAdeConfig } from "@pane-ade/core";
import { join } from "pathe";
import { readDoctorFacts, releasesSince } from "./doctor-facts.ts";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ade-doctor-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function facts(database: string, error: string | null = null) {
  // rules: TS-04 exception — a partial config is enough for a reader of three fields;
  // remove when PaneAdeConfig has a test builder.
  const config = { database, configDir: dir, sections: {} } as unknown as PaneAdeConfig;
  return readDoctorFacts({
    config,
    configService: { status: () => ({ checkedAt: "t", error }) },
    upgradedFrom: null,
  });
}

// @unit server.read-doctor-facts-test The doctor reads the files and the config status of the running server
describe("readDoctorFacts", () => {
  test("passes on the config status with the local override missing", async () => {
    expect((await facts(join(dir, "pane-ade.db"), "bad edit")).config).toEqual({
      checkedAt: "t",
      error: "bad edit",
      localPath: join(dir, "pane-ade.local.json"),
      localExists: false,
    });
  });

  test("notices a local override that exists", async () => {
    writeFileSync(join(dir, "pane-ade.local.json"), "{}");
    expect((await facts(join(dir, "pane-ade.db"))).config.localExists).toBe(true);
  });

  test("measures the database file", async () => {
    const database = join(dir, "pane-ade.db");
    writeFileSync(database, "12345");
    expect((await facts(database)).database).toEqual({ bytes: 5, error: null });
  });

  test("a database that does not exist yet has no size and no error", async () => {
    expect((await facts(join(dir, "missing.db"))).database).toEqual({ bytes: null, error: null });
  });

  // Windows answers ENOENT, not ENOTDIR, for a path below a file, so the database reads as one that
  // does not exist yet: the test has no Windows equivalent.
  test.skipIf(process.platform === "win32")(
    "a database that cannot be read reports why",
    async () => {
      const file = join(dir, "a-file");
      writeFileSync(file, "x");
      // NOTE: A file where a folder should be fails with ENOTDIR, which is not "does not exist yet".
      const { database } = await facts(join(file, "pane-ade.db"));
      expect(database.error).toContain("ENOTDIR");
    },
  );

  test("lists no themes when there are none, and says where the log file is", async () => {
    const result = await facts(join(dir, "pane-ade.db"));
    expect(result.themes).toEqual([]);
    expect(result.logFile).toBe(join(dir, "diagnostics.log"));
  });
});

// @unit server.releases-since-test After an upgrade the doctor lists every release since the version before it
describe("releasesSince", () => {
  const changelog = Array.from(
    { length: 8 },
    (_, i) => `## 0.${8 - i}.0 - 2026-12-0${8 - i}\n\n- change ${8 - i}\n`,
  ).join("\n");

  test("without an upgrade, lists the newest five", () => {
    expect(releasesSince(changelog, null).map((release) => release.version)).toEqual([
      "0.8.0",
      "0.7.0",
      "0.6.0",
      "0.5.0",
      "0.4.0",
    ]);
  });

  test("after a long jump, lists every release since the version before it", () => {
    expect(releasesSince(changelog, "0.1.0")).toHaveLength(7);
  });
});
