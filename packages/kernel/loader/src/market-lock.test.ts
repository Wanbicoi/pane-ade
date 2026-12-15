import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listInstalled } from "./market.ts";

function configDir(lock: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), "pane-ade-market-lock-"));
  writeFileSync(join(dir, "market.lock.json"), JSON.stringify(lock));
  return dir;
}

describe("market lock", () => {
  test("reads the installed entries", () => {
    const dir = configDir({
      version: 1,
      userPanes: [{ id: "notes", repo: "r", ref: null, commit: "abc", installedAt: "now" }],
    });
    expect(listInstalled(dir)).toEqual([
      { id: "notes", repo: "r", ref: null, commit: "abc", installedAt: "now" },
    ]);
  });

  test("no lock file means nothing is installed", () => {
    expect(listInstalled(mkdtempSync(join(tmpdir(), "pane-ade-market-lock-")))).toEqual([]);
  });

  test("a lock entry missing a field is rejected with its path", () => {
    const dir = configDir({ version: 1, userPanes: [{ id: "notes" }] });
    expect(() => listInstalled(dir)).toThrow(/invalid market.lock.json at userPanes\.0/);
  });
});
