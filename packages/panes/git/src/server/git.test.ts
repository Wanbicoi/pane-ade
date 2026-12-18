/// <reference types="bun" />
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createLocalHost } from "../../../../kernel/host/src/index.ts";
import {
  compareFiles,
  createFetchStatus,
  listChanges,
  openFailure,
  parseNameStatus,
  parseNumstat,
  parseStatus,
  readFileDiff,
} from "./git.ts";

const roots: string[] = [];
const host = createLocalHost();

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function makeRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "pane-ade-git-"));
  roots.push(root);
  return root;
}

async function makeRepo(): Promise<string> {
  const root = await makeRoot();
  execFileSync("git", ["init", "-q", root]);
  // A runner has no global identity, and a merge commits with one.
  execFileSync("git", ["-C", root, "config", "user.email", "test@example.com"]);
  execFileSync("git", ["-C", root, "config", "user.name", "test"]);
  return root;
}

async function write(root: string, relativePath: string, content: string): Promise<void> {
  const path = join(root, relativePath);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

function commit(root: string, message = "init"): void {
  execFileSync("git", [
    "-C",
    root,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit",
    "-qm",
    message,
  ]);
}

function statuses(changes: { path: string; status: string }[]): Record<string, string> {
  return Object.fromEntries(changes.map((change) => [change.path, change.status]));
}

describe("openFailure", () => {
  test("carries git's reason for a repository it refused to open", () => {
    expect(openFailure("detected dubious ownership in repository at '/r'").message).toBe(
      "git repository could not be opened: detected dubious ownership in repository at '/r'",
    );
  });

  test("keeps the generic message when git gave no reason", () => {
    expect(openFailure("").message).toBe("git repository could not be opened");
  });
});

describe("parseStatus", () => {
  test("reads one NUL-ended entry per file and classifies the status pair", () => {
    const output = [
      " M modified.txt",
      "M  staged-modified.txt",
      "A  added.txt",
      " D deleted.txt",
      "D  staged-deleted.txt",
      "AD added-then-removed.txt",
      "?? untracked.txt",
      "!! ignored.txt",
      "UU both-changed.txt",
      "AA both-added.txt",
      "DD both-deleted.txt",
      "AU ours-added.txt",
      "",
    ].join("\0");
    expect(statuses(parseStatus(output))).toEqual({
      "modified.txt": "modified",
      "staged-modified.txt": "modified",
      "added.txt": "added",
      "deleted.txt": "deleted",
      "staged-deleted.txt": "deleted",
      "added-then-removed.txt": "deleted",
      "untracked.txt": "untracked",
      "both-changed.txt": "conflict",
      "both-added.txt": "conflict",
      "both-deleted.txt": "conflict",
      "ours-added.txt": "conflict",
    });
  });

  test("keeps a path with spaces and non-ASCII characters whole", () => {
    expect(parseStatus("?? my file — ünï.txt\0")).toEqual([
      { path: "my file — ünï.txt", status: "untracked" },
    ]);
  });

  test("skips the old path a rename record would add", () => {
    expect(statuses(parseStatus("R  new.txt\0old.txt\0 M other.txt\0"))).toEqual({
      "new.txt": "modified",
      "other.txt": "modified",
    });
  });

  test("an empty output has no changes", () => {
    expect(parseStatus("")).toEqual([]);
  });
});

describe("parseNameStatus", () => {
  test("pairs each status letter with its path", () => {
    expect(
      statuses(
        parseNameStatus(
          ["A", "new.txt", "D", "gone.txt", "M", "kept.txt", "U", "x.txt", ""].join("\0"),
        ),
      ),
    ).toEqual({
      "new.txt": "added",
      "gone.txt": "deleted",
      "kept.txt": "modified",
      "x.txt": "conflict",
    });
  });

  test("treats a type change as a modification", () => {
    expect(parseNameStatus("T\0link.txt\0")).toEqual([{ path: "link.txt", status: "modified" }]);
  });

  test("takes the new path of a rename record", () => {
    expect(parseNameStatus("R100\0old.txt\0new.txt\0M\0a.txt\0")).toEqual([
      { path: "new.txt", status: "modified" },
      { path: "a.txt", status: "modified" },
    ]);
  });
});

describe("listChanges", () => {
  test("reports a missing repository instead of failing", async () => {
    const root = await makeRoot();
    await write(root, "file.txt", "");
    expect(await listChanges(host, root, 2000)).toEqual({
      repo: false,
      changes: [],
      truncated: false,
    });
  });

  test("classifies modified, added, deleted, and untracked files", async () => {
    const root = await makeRepo();
    await write(root, "modified.txt", "one");
    await write(root, "deleted.txt", "gone");
    execFileSync("git", ["-C", root, "add", "."]);
    commit(root);
    await write(root, "modified.txt", "two");
    await unlink(join(root, "deleted.txt"));
    await write(root, "staged.txt", "new");
    execFileSync("git", ["-C", root, "add", "staged.txt"]);
    await write(root, "untracked.txt", "?");

    const result = await listChanges(host, root, 2000);

    expect(result.repo).toBe(true);
    expect(result.truncated).toBe(false);
    expect(statuses(result.changes)).toEqual({
      "deleted.txt": "deleted",
      "modified.txt": "modified",
      "staged.txt": "added",
      "untracked.txt": "untracked",
    });
  });

  test("keeps paths relative to a workspace nested in the repository", async () => {
    const root = await makeRepo();
    await write(root, "packages/app/src/a.ts", "one");
    await write(root, "elsewhere.ts", "one");
    execFileSync("git", ["-C", root, "add", "."]);
    commit(root);
    await write(root, "packages/app/src/a.ts", "two");
    await write(root, "packages/app/deep/untracked.txt", "?");

    const result = await listChanges(host, join(root, "packages/app"), 2000);

    expect(result.repo).toBe(true);
    expect(result.changes).toEqual([
      { path: "deep/untracked.txt", status: "untracked" },
      { path: "src/a.ts", status: "modified", stats: { added: 1, deleted: 1 } },
    ]);
  });

  test("caps the changed-file list", async () => {
    const root = await makeRepo();
    for (const name of ["a.txt", "b.txt", "c.txt"]) await write(root, name, "x");
    const result = await listChanges(host, root, 2);
    expect(result.changes).toHaveLength(2);
    expect(result.truncated).toBe(true);
  });

  test("skips ignored files", async () => {
    const root = await makeRepo();
    await write(root, ".gitignore", "ignored.txt\n");
    await write(root, "ignored.txt", "x");

    const result = await listChanges(host, root, 2000);

    expect(statuses(result.changes)).toEqual({ ".gitignore": "untracked" });
  });

  test("reports merge conflicts", async () => {
    const root = await makeRepo();
    await write(root, "file.txt", "base\n");
    execFileSync("git", ["-C", root, "add", "."]);
    commit(root);
    execFileSync("git", ["-C", root, "checkout", "-qb", "other"]);
    await write(root, "file.txt", "other\n");
    execFileSync("git", ["-C", root, "commit", "-qam", "other"]);
    execFileSync("git", ["-C", root, "checkout", "-q", "-"]);
    await write(root, "file.txt", "main\n");
    execFileSync("git", ["-C", root, "commit", "-qam", "main"]);
    try {
      execFileSync("git", ["-C", root, "merge", "other"], { stdio: "ignore" });
    } catch {
      // The merge is expected to conflict.
    }

    const result = await listChanges(host, root, 2000);

    expect(statuses(result.changes)["file.txt"]).toBe("conflict");
  });

  test("lists changes from a linked worktree", async () => {
    const root = await makeRepo();
    await write(root, "file.txt", "one\n");
    execFileSync("git", ["-C", root, "add", "."]);
    commit(root);
    const worktree = join(await makeRoot(), "wt");
    execFileSync("git", ["-C", root, "worktree", "add", "-q", worktree, "-b", "pane"]);
    await write(worktree, "file.txt", "two\n");

    const result = await listChanges(host, worktree, 2000);

    expect(result.repo).toBe(true);
    expect(result.changes).toEqual([
      { path: "file.txt", status: "modified", stats: { added: 1, deleted: 1 } },
    ]);
  });
});

describe("readFileDiff", () => {
  test("refuses a path outside the workspace root", async () => {
    const root = await makeRepo();
    const other = await makeRoot();
    await write(other, "x.txt", "secret\n");

    await expect(readFileDiff(host, root, join(other, "x.txt"))).rejects.toThrow(
      "path escapes the workspace",
    );
    await expect(readFileDiff(host, root, root)).rejects.toThrow("path escapes the workspace");
  });

  test("returns HEAD and working tree content for a modified file", async () => {
    const root = await makeRepo();
    await write(root, "file.txt", "one\n");
    execFileSync("git", ["-C", root, "add", "."]);
    commit(root);
    await write(root, "file.txt", "two\n");

    expect(await readFileDiff(host, root, join(root, "file.txt"))).toEqual({
      status: "ok",
      base: "one\n",
      current: "two\n",
    });
  });

  test("reports new files with no base side", async () => {
    const root = await makeRepo();
    await write(root, "new.txt", "hello\n");

    expect(await readFileDiff(host, root, join(root, "new.txt"))).toEqual({
      status: "ok",
      base: null,
      current: "hello\n",
    });
  });

  test("reports deleted files with no working tree side", async () => {
    const root = await makeRepo();
    await write(root, "gone.txt", "bye\n");
    execFileSync("git", ["-C", root, "add", "."]);
    commit(root);
    await unlink(join(root, "gone.txt"));

    expect(await readFileDiff(host, root, join(root, "gone.txt"))).toEqual({
      status: "ok",
      base: "bye\n",
      current: null,
    });
  });

  test("refuses binary files", async () => {
    const root = await makeRepo();
    await writeFile(join(root, "image.bin"), Buffer.from([0, 1, 2, 3]));

    expect(await readFileDiff(host, root, join(root, "image.bin"))).toEqual({
      status: "binary",
      base: null,
      current: null,
    });
  });

  test("refuses oversized working tree files", async () => {
    const root = await makeRepo();
    await write(root, "big.txt", "x".repeat(2 * 1024 * 1024 + 1));

    expect(await readFileDiff(host, root, join(root, "big.txt"))).toEqual({
      status: "too-large",
      base: null,
      current: null,
    });
  });

  test("refuses oversized HEAD files", async () => {
    const root = await makeRepo();
    await write(root, "big.txt", "x".repeat(2 * 1024 * 1024 + 1));
    execFileSync("git", ["-C", root, "add", "."]);
    commit(root);
    await write(root, "big.txt", "small\n");

    expect(await readFileDiff(host, root, join(root, "big.txt"))).toEqual({
      status: "too-large",
      base: null,
      current: null,
    });
  });

  test("trims paths for a workspace nested in the repository", async () => {
    const root = await makeRepo();
    await write(root, "packages/app/a.ts", "one");
    execFileSync("git", ["-C", root, "add", "."]);
    commit(root);
    await write(root, "packages/app/a.ts", "two");

    const workspace = join(root, "packages/app");
    expect(await readFileDiff(host, workspace, join(workspace, "a.ts"))).toEqual({
      status: "ok",
      base: "one",
      current: "two",
    });
  });
});

describe("a revision range", () => {
  async function makePaneRepo(): Promise<string> {
    const root = await makeRepo();
    await write(root, "keep.txt", "one\n");
    await write(root, "gone.txt", "bye\n");
    execFileSync("git", ["-C", root, "add", "."]);
    commit(root, "base");
    execFileSync("git", ["-C", root, "branch", "-M", "main"]);
    execFileSync("git", ["-C", root, "checkout", "-qb", "pane"]);
    await write(root, "keep.txt", "two\n");
    await write(root, "added.txt", "new\n");
    await unlink(join(root, "gone.txt"));
    execFileSync("git", ["-C", root, "add", "."]);
    commit(root, "pane");
    return root;
  }

  test("lists what a branch changed, even when the working tree is clean", async () => {
    const root = await makePaneRepo();

    expect(statuses((await listChanges(host, root, 2000)).changes)).toEqual({});
    const result = await listChanges(host, root, 2000, "main...pane");

    expect(statuses(result.changes)).toEqual({
      "added.txt": "added",
      "gone.txt": "deleted",
      "keep.txt": "modified",
    });
  });

  test("a bare revision includes uncommitted and untracked work", async () => {
    const root = await makePaneRepo();
    await write(root, "keep.txt", "three\n");
    await write(root, "loose.txt", "x\n");

    const result = await listChanges(host, root, 2000, "main");

    expect(statuses(result.changes)).toEqual({
      "added.txt": "added",
      "gone.txt": "deleted",
      "keep.txt": "modified",
      "loose.txt": "untracked",
    });
  });

  test("three dots compare against the merge-base, two dots against the tip", async () => {
    const root = await makePaneRepo();
    execFileSync("git", ["-C", root, "checkout", "-q", "main"]);
    await write(root, "main-only.txt", "m\n");
    execFileSync("git", ["-C", root, "add", "."]);
    commit(root, "main moves on");

    const threeDots = statuses((await listChanges(host, root, 2000, "main...pane")).changes);
    const twoDots = statuses((await listChanges(host, root, 2000, "main..pane")).changes);

    expect(threeDots["main-only.txt"]).toBeUndefined();
    expect(twoDots["main-only.txt"]).toBe("deleted");
  });

  test("reads the two sides of a file at the range's commits", async () => {
    const root = await makePaneRepo();

    expect(await readFileDiff(host, root, join(root, "keep.txt"), "main..pane")).toEqual({
      status: "ok",
      base: "one\n",
      current: "two\n",
    });
    expect(await readFileDiff(host, root, join(root, "gone.txt"), "main..pane")).toEqual({
      status: "ok",
      base: "bye\n",
      current: null,
    });
  });

  test("a bare revision reads the working tree as the current side", async () => {
    const root = await makePaneRepo();
    await write(root, "keep.txt", "three\n");

    expect((await readFileDiff(host, root, join(root, "keep.txt"), "main")).current).toBe(
      "three\n",
    );
  });

  test("refuses histories with no common ancestor and revisions that are not commits", async () => {
    const root = await makePaneRepo();
    execFileSync("git", ["-C", root, "checkout", "-q", "--orphan", "island"]);
    await write(root, "solo.txt", "x\n");
    execFileSync("git", ["-C", root, "add", "solo.txt"]);
    commit(root, "island");

    await expect(listChanges(host, root, 2000, "main...island")).rejects.toThrow(
      "share no history",
    );
    await expect(listChanges(host, root, 2000, "main...island^{tree}")).rejects.toThrow(
      "unknown revision",
    );
  });

  test("accepts a tag as either side", async () => {
    const root = await makePaneRepo();
    execFileSync("git", ["-C", root, "tag", "v1", "main"]);

    const result = await listChanges(host, root, 2000, "v1..pane");

    expect(statuses(result.changes)["keep.txt"]).toBe("modified");
  });

  test("truncates a long range listing and says so", async () => {
    const root = await makePaneRepo();

    const result = await listChanges(host, root, 1, "main..pane");

    expect(result.changes).toHaveLength(1);
    expect(result.truncated).toBe(true);
  });

  test("refuses an unknown revision and an option-like one", async () => {
    const root = await makePaneRepo();

    await expect(listChanges(host, root, 2000, "nope...HEAD")).rejects.toThrow("unknown revision");
    await expect(listChanges(host, root, 2000, "--output=x")).rejects.toThrow("not a valid");
    await expect(readFileDiff(host, root, join(root, "keep.txt"), "a b")).rejects.toThrow(
      "not a valid",
    );
  });
});

describe("fetchStatus", () => {
  let fetchStatus: ReturnType<typeof createFetchStatus>;

  beforeEach(() => {
    fetchStatus = createFetchStatus();
  });

  function git(cwd: string, ...args: string[]): void {
    execFileSync(
      "git",
      ["-C", cwd, "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args],
      { stdio: "ignore" },
    );
  }

  async function makeRemoteFixture(): Promise<string> {
    const base = await makeRoot();
    const remote = join(base, "remote.git");
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", remote], { stdio: "ignore" });
    const work = join(base, "work");
    execFileSync("git", ["clone", "-q", remote, work], { stdio: "ignore" });
    await write(work, "a.txt", "one\n");
    git(work, "add", ".");
    git(work, "commit", "-qm", "first");
    git(work, "push", "-q", "-u", "origin", "main");
    const other = join(base, "other");
    execFileSync("git", ["clone", "-q", remote, other], { stdio: "ignore" });
    await write(other, "b.txt", "two\n");
    git(other, "add", ".");
    git(other, "commit", "-qm", "second");
    git(other, "push", "-q");
    return work;
  }

  test("reports a missing repository instead of failing", async () => {
    const root = await makeRoot();
    expect(await fetchStatus(host, root, { fetch: true })).toEqual({
      repo: false,
      branch: null,
      upstream: null,
      ahead: null,
      behind: null,
      fetchedAt: null,
      error: null,
    });
  });

  test("fetches and reports how far the branch is behind and then ahead", async () => {
    const work = await makeRemoteFixture();

    const behind = await fetchStatus(host, work, { fetch: true });
    expect(behind).toMatchObject({
      repo: true,
      branch: "main",
      upstream: "origin/main",
      ahead: 0,
      behind: 1,
      error: null,
    });
    expect(behind.fetchedAt).not.toBeNull();

    await write(work, "c.txt", "three\n");
    git(work, "add", ".");
    git(work, "commit", "-qm", "third");

    expect(await fetchStatus(host, work, { fetch: false })).toMatchObject({ ahead: 1, behind: 1 });
  });

  test("reads the refs on disk without fetching", async () => {
    const work = await makeRemoteFixture();

    expect(await fetchStatus(host, work, { fetch: false })).toMatchObject({
      upstream: "origin/main",
      behind: 0,
    });
  });

  test("a failing fetch keeps the counts and reports the error", async () => {
    const work = await makeRemoteFixture();
    git(work, "remote", "set-url", "origin", "/nonexistent/pane-ade.git");

    const status = await fetchStatus(host, work, { fetch: true });

    expect(status.upstream).toBe("origin/main");
    expect(status.ahead).toBe(0);
    expect(status.error).toBeTruthy();
  });
});

describe("compareFiles", () => {
  test("compares two files outside any repository", async () => {
    const root = await makeRoot();
    await write(root, "a.json", '{"a":1}\n');
    await write(root, "b.json", '{"a":2}\n');
    expect(await compareFiles(host, join(root, "a.json"), join(root, "b.json"))).toEqual({
      status: "ok",
      base: '{"a":1}\n',
      current: '{"a":2}\n',
    });
  });

  test("reports a missing file as an empty side", async () => {
    const root = await makeRoot();
    await write(root, "b.json", "x");
    expect(await compareFiles(host, join(root, "a.json"), join(root, "b.json"))).toEqual({
      status: "ok",
      base: null,
      current: "x",
    });
  });

  test("refuses a binary file", async () => {
    const root = await makeRoot();
    await write(root, "a.bin", "a\0b");
    await write(root, "b.json", "x");
    expect((await compareFiles(host, join(root, "a.bin"), join(root, "b.json"))).status).toBe(
      "binary",
    );
  });
});

describe("parseNumstat", () => {
  test("reads the added and deleted counts of each NUL-ended path", () => {
    expect(parseNumstat("3\t1\ta.ts\x000\t5\tb ts\0")).toEqual(
      new Map([
        ["a.ts", { added: 3, deleted: 1 }],
        ["b ts", { added: 0, deleted: 5 }],
      ]),
    );
  });

  test("leaves a binary file uncounted", () => {
    expect([...parseNumstat("-\t-\timage.png\0")]).toEqual([]);
  });

  test("an empty output counts nothing", () => {
    expect(parseNumstat("").size).toBe(0);
  });
});

describe("line counts in the change list", () => {
  test("count a modified file's added and deleted lines against HEAD", async () => {
    const root = await makeRepo();
    await write(root, "a.txt", "one\ntwo\nthree\n");
    execFileSync("git", ["-C", root, "add", "."]);
    commit(root);
    await write(root, "a.txt", "one\n2\nthree\nfour\n");
    await write(root, "loose.txt", "x\n");

    const byPath = Object.fromEntries(
      (await listChanges(host, root, 2000)).changes.map((change) => [change.path, change.stats]),
    );

    expect(byPath["a.txt"]).toEqual({ added: 2, deleted: 1 });
    expect(byPath["loose.txt"]).toBeUndefined();
  });

  test("count what a range changed", async () => {
    const root = await makeRepo();
    await write(root, "a.txt", "one\n");
    execFileSync("git", ["-C", root, "add", "."]);
    commit(root, "base");
    execFileSync("git", ["-C", root, "branch", "-M", "main"]);
    execFileSync("git", ["-C", root, "checkout", "-qb", "pane"]);
    await write(root, "a.txt", "one\ntwo\nthree\n");
    await write(root, "b.txt", "new\n");
    execFileSync("git", ["-C", root, "add", "."]);
    commit(root, "pane");

    const result = await listChanges(host, root, 2000, "main..pane");

    expect(Object.fromEntries(result.changes.map((change) => [change.path, change.stats]))).toEqual(
      {
        "a.txt": { added: 2, deleted: 0 },
        "b.txt": { added: 1, deleted: 0 },
      },
    );
  });

  test("leave a repository without a commit uncounted", async () => {
    const root = await makeRepo();
    await write(root, "a.txt", "x\n");

    const result = await listChanges(host, root, 2000);

    expect(result.changes).toEqual([{ path: "a.txt", status: "untracked" }]);
  });

  test("skip a binary file", async () => {
    const root = await makeRepo();
    await write(root, "a.bin", "a\0b");
    execFileSync("git", ["-C", root, "add", "."]);
    commit(root);
    await write(root, "a.bin", "c\0d\0");

    const [change] = (await listChanges(host, root, 2000)).changes;

    expect(change).toEqual({ path: "a.bin", status: "modified" });
  });
});
