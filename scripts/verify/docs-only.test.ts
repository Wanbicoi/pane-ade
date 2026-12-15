import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { envWithoutGitHook } from "./clean-env.ts";
import { allMarkdown, docsOnlySincePass } from "./docs-only.ts";
import { recentPasses, recordPass, workingTreeHash } from "./pass-cache.ts";

describe("docs-only change", () => {
  test("Markdown files alone count as docs", () => {
    expect(allMarkdown(["docs/tooling.md", ".claude/skills/ui/SKILL.md"])).toBe(true);
  });

  test("any other file makes it a code change", () => {
    expect(allMarkdown(["docs/tooling.md", "scripts/verify/verify.ts"])).toBe(false);
    expect(allMarkdown(["docs/examples/pane-ade.example.json"])).toBe(false);
  });

  test("no change is not a docs change", () => {
    expect(allMarkdown([])).toBe(false);
  });
});

let repo: string;

function write(path: string, text: string): void {
  const file = join(repo, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function git(...args: string[]): void {
  const run = Bun.spawnSync(["git", ...args], { cwd: repo, env: envWithoutGitHook() });
  if (run.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr.toString()}`);
}

/** Records a pass for the current tree and dates it `ageS` seconds ago, so ordering is exact. */
async function pass(mode: "commit" | "default", ageS: number): Promise<string> {
  const tree = await workingTreeHash(repo);
  await recordPass(tree, mode, repo);
  const at = new Date(Date.now() - ageS * 1000);
  utimesSync(join(repo, ".git", "verify-pass", tree), at, at);
  return tree;
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "docs-only-"));
  git("init", "-q");
  write("src/a.ts", "export const a = 1;\n");
  write("docs/guide.md", "# Guide\n");
  write("docs/skill.md", "# Skill\n");
  write("src/skill.test.ts", 'const path = "docs/skill.md";\n');
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe("tests skipped after a pass", () => {
  test("a Markdown edit since a default pass skips them", async () => {
    const passed = await pass("default", 10);
    write("docs/guide.md", "# Guide, edited\n");
    expect(await docsOnlySincePass(await workingTreeHash(repo), "default", repo)).toBe(passed);
  });

  test("a code edit since the pass runs them", async () => {
    await pass("default", 10);
    write("src/a.ts", "export const a = 2;\n");
    expect(await docsOnlySincePass(await workingTreeHash(repo), "default", repo)).toBeUndefined();
  });

  test("a doc a test file names runs them", async () => {
    await pass("default", 10);
    write("docs/skill.md", "# Skill, edited\n");
    expect(await docsOnlySincePass(await workingTreeHash(repo), "default", repo)).toBeUndefined();
  });

  test("a commit-hook pass does not vouch for the full suite", async () => {
    await pass("commit", 10);
    write("docs/guide.md", "# Guide, edited\n");
    expect(await docsOnlySincePass(await workingTreeHash(repo), "default", repo)).toBeUndefined();
  });
});

describe("recent passes", () => {
  test("lists covering passes newest first, up to the limit", async () => {
    const oldest = await pass("default", 30);
    write("docs/guide.md", "# Guide 2\n");
    const middle = await pass("default", 20);
    write("docs/guide.md", "# Guide 3\n");
    await pass("commit", 15);
    write("docs/guide.md", "# Guide 4\n");
    const newest = await pass("default", 10);
    expect(await recentPasses("default", 5, repo)).toEqual([newest, middle, oldest]);
    expect(await recentPasses("default", 2, repo)).toEqual([newest, middle]);
  });
});
