import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { embeddedSource, packSource, writeSource } from "./source.ts";

const REPO = resolve(import.meta.dir, "..", "..", "..", "..");

/**
 * Fills `repo` with a git repository of its own holding the source folders, committed, so the test
 * does not depend on the checkout having a .git (a copy of the tree on Windows has none). The root
 * `.gitignore` is copied so that `git add` skips what the checkout ignores. `node_modules` and
 * symlinks are left out: creating a symlink needs a privilege Windows does not give by default.
 */
function populateRepo(repo: string): void {
  cpSync(join(REPO, ".gitignore"), join(repo, ".gitignore"));
  for (const root of ["packages", "docs"]) {
    cpSync(join(REPO, root), join(repo, root), {
      recursive: true,
      filter: (path) =>
        !path.split(/[\\/]/).includes("node_modules") && !lstatSync(path).isSymbolicLink(),
    });
  }
  const git = (...args: string[]) => {
    const run = spawnSync("git", args, { cwd: repo, encoding: "utf8" });
    if (run.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${run.stderr}`);
  };
  git("init", "-q");
  git("add", "-A");
  git(
    "-c",
    "user.name=pane-ade test",
    "-c",
    "user.email=test@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-q",
    "-m",
    "source",
  );
}

// @unit cli.source-test The source export writes the tracked code and docs, from the archive or the repo
describe("pane-ade ref source", () => {
  let repo = "";
  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), "ade-source-repo-"));
    populateRepo(repo);
  }, 120_000);
  afterAll(() => {
    // Only a folder this test made is removed: an empty path would mean the working directory.
    if (repo !== "") rmSync(repo, { recursive: true, force: true });
  });

  test("writes the repository's code and docs into a new folder", async () => {
    const dir = join(mkdtempSync(join(tmpdir(), "ade-source-")), "out");
    const count = await writeSource(dir, repo);
    expect(count).toBeGreaterThan(100);
    expect(readFileSync(join(dir, "packages/apps/cli/bin/source.ts"), "utf8")).toBe(
      readFileSync(join(REPO, "packages/apps/cli/bin/source.ts"), "utf8"),
    );
    expect(existsSync(join(dir, "docs/placement.md"))).toBe(true);
    expect(existsSync(join(dir, "scripts"))).toBe(false);
  }, 60_000);

  test("reads the embedded archive when the binary carries one", async () => {
    const archive = join(mkdtempSync(join(tmpdir(), "ade-archive-")), "source.gz");
    writeFileSync(archive, packSource(repo));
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
