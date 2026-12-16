import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { embeddedSource, packSource, writeSource } from "./source.ts";

const REPO = resolve(import.meta.dir, "..", "..", "..", "..");

// @unit cli.source-test The source export writes the tracked code and docs, from the archive or the repo
describe("pane-ade ref source", () => {
  test("writes the repository's code and docs into a new folder", async () => {
    const dir = join(mkdtempSync(join(tmpdir(), "ade-source-")), "out");
    const count = await writeSource(dir, REPO);
    expect(count).toBeGreaterThan(100);
    expect(readFileSync(join(dir, "packages/apps/cli/bin/source.ts"), "utf8")).toBe(
      readFileSync(join(REPO, "packages/apps/cli/bin/source.ts"), "utf8"),
    );
    expect(existsSync(join(dir, "docs/placement.md"))).toBe(true);
    expect(existsSync(join(dir, "scripts"))).toBe(false);
  }, 60_000);

  test("reads the embedded archive when the binary carries one", async () => {
    const archive = join(mkdtempSync(join(tmpdir(), "ade-archive-")), "source.gz");
    writeFileSync(archive, packSource(REPO));
    embeddedSource.archive = archive;
    try {
      const dir = mkdtempSync(join(tmpdir(), "ade-source-"));
      await writeSource(dir, "/nonexistent");
      expect(existsSync(join(dir, "packages/apps/cli/bin/cli.ts"))).toBe(true);
    } finally {
      embeddedSource.archive = null;
    }
  }, 60_000);

  test("refuses a folder that already has files", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ade-source-"));
    writeFileSync(join(dir, "mine.txt"), "x");
    expect(writeSource(dir, REPO)).rejects.toThrow(/not empty/);
  });
});
