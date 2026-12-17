import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { snapshotsOnMain } from "./pane-api-baseline.ts";

let repo: string;

function git(...args: string[]): void {
  const run = spawnSync("git", args, { cwd: repo, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
}

function commit(file: string, text: string): void {
  writeFileSync(join(repo, file), text);
  git("add", file);
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-m", "c");
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "pane-api-baseline-"));
  git("init", "-b", "main");
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe("the snapshot a branch is held to", () => {
  test("is the files as main had them where the branch left, whatever the branch did since", () => {
    commit("a.md", "a on main");
    commit("b.md", "b on main");
    git("checkout", "-b", "work");
    commit("a.md", "rewritten on the branch");
    expect(snapshotsOnMain(repo, ["a.md", "b.md"])).toEqual(["a on main", "b on main"]);
  });

  test("leaves out a file main does not have, and is empty when it has none", () => {
    commit("a.md", "a on main");
    git("checkout", "-b", "work");
    commit("b.md", "new on the branch");
    expect(snapshotsOnMain(repo, ["a.md", "b.md"])).toEqual(["a on main"]);
    expect(snapshotsOnMain(repo, ["b.md"])).toEqual([]);
  });

  test("is undefined when git cannot find main", () => {
    commit("a.md", "x");
    git("checkout", "-b", "work");
    git("branch", "-m", "main", "trunk");
    expect(snapshotsOnMain(repo, ["a.md"])).toBeUndefined();
  });
});
